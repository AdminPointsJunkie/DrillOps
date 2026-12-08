using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Web.Script.Serialization;

// Native-only worker. The correction engine supplies profile-bound paths and hashes.
// Every source remains exclusively locked until commit verification or rollback ends.
internal static class CollarCorrectionFiles
{
    private static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = 1024 * 1024 };
    internal static Action<int> AfterWriteForTests;
    private sealed class Target
    {
        internal string Source, Stage, Backup, Before, After;
        internal FileStream StageStream, BackupStream;
    }
    internal static int CheckLocks(string requestPath) { return Run(requestPath, false); }
    internal static int Commit(string requestPath) { return Run(requestPath, true); }
    private static int Run(string path, bool commit)
    {
        Dictionary<string, object> result;
        try
        {
            var request = Json.Deserialize<Dictionary<string, object>>(File.ReadAllText(path));
            result = commit ? CommitRequest(request) : CheckRequest(request);
        }
        catch (Exception ex) { result = Result(false, "blocked", ex.Message); }
        Console.WriteLine(Json.Serialize(result));
        return (bool)result["ok"] ? 0 : 1;
    }
    private static Dictionary<string, object> Result(bool ok, string state, string message)
    {
        return new Dictionary<string, object> { { "ok", ok }, { "state", state }, { "message", message } };
    }
    private static string Value(Dictionary<string, object> item, string key)
    {
        object value; if (!item.TryGetValue(key, out value) || !(value is string) || String.IsNullOrWhiteSpace((string)value)) throw new InvalidDataException("Missing " + key + ".");
        return (string)value;
    }
    private static IEnumerable<object> Items(Dictionary<string, object> item, string key)
    {
        object value; if (!item.TryGetValue(key, out value) || !(value is IEnumerable) || value is string) throw new InvalidDataException("Missing " + key + ".");
        return ((IEnumerable)value).Cast<object>();
    }
    private static string FullPath(string path)
    {
        if (!Path.IsPathRooted(path) || path.StartsWith(@"\\?\", StringComparison.Ordinal) || path.StartsWith(@"\\.\", StringComparison.Ordinal)) throw new InvalidDataException("A normal absolute file path is required.");
        string full = Path.GetFullPath(path);
        if (!String.Equals(path.TrimEnd('\\'), full.TrimEnd('\\'), StringComparison.OrdinalIgnoreCase)) throw new InvalidDataException("File paths must already be fully resolved.");
        string remainder = full.Substring(Path.GetPathRoot(full).Length);
        if (remainder.IndexOf(':') >= 0) throw new InvalidDataException("Alternate file streams are not supported.");
        for (string current = full; !String.IsNullOrEmpty(current); current = Path.GetDirectoryName(current))
        {
            if ((File.Exists(current) || Directory.Exists(current)) && (File.GetAttributes(current) & FileAttributes.ReparsePoint) != 0) throw new IOException("Linked source or transaction paths are not supported: " + current);
            if (String.Equals(current, Path.GetPathRoot(current), StringComparison.OrdinalIgnoreCase)) break;
        }
        return full;
    }
    private static string Digest(string value)
    {
        if (value.Length != 64 || value.Any(c => !Uri.IsHexDigit(c))) throw new InvalidDataException("Expected SHA-256 digest.");
        return value.ToLowerInvariant();
    }
    private static string Hash(Stream stream)
    {
        stream.Position = 0;
        using (var sha = SHA256.Create()) { string hash = BitConverter.ToString(sha.ComputeHash(stream)).Replace("-", "").ToLowerInvariant(); stream.Position = 0; return hash; }
    }
    private static void RequireHash(Stream stream, string hash, string description)
    {
        if (Hash(stream) != hash) throw new IOException(description + " changed. Run the audit and preview again.");
    }
    internal static Dictionary<string, object> CheckRequest(Dictionary<string, object> request)
    {
        var streams = new List<FileStream>();
        try
        {
            var paths = Items(request, "files").Select(x => FullPath((string)x)).Distinct(StringComparer.OrdinalIgnoreCase).OrderBy(x => x, StringComparer.OrdinalIgnoreCase).ToArray();
            if (paths.Length == 0 || paths.Length > 3) throw new InvalidDataException("Expected one to three collar source files.");
            var readOnly = new HashSet<string>(request.ContainsKey("readOnlyFiles") ? Items(request, "readOnlyFiles").Select(x => FullPath((string)x)) : Enumerable.Empty<string>(), StringComparer.OrdinalIgnoreCase);
            if (readOnly.Any(p => !paths.Contains(p, StringComparer.OrdinalIgnoreCase))) throw new InvalidDataException("Read-only guards must be listed source files.");
            foreach (string path in paths) streams.Add(new FileStream(path, FileMode.Open, readOnly.Contains(path) ? FileAccess.Read : FileAccess.ReadWrite, FileShare.None));
            return new Dictionary<string, object> { { "ok", true }, { "checked", paths } };
        }
        finally { foreach (var stream in streams) stream.Dispose(); }
    }
    internal static Dictionary<string, object> CommitRequest(Dictionary<string, object> request)
    {
        var held = new Dictionary<string, FileStream>(StringComparer.OrdinalIgnoreCase);
        var targets = new List<Target>(); var attempted = new List<Target>();
        FileStream journal = null; string journalPath = null;
        var errors = new List<string>();
        try
        {
            journalPath = FullPath(Value(request, "journalPath"));
            var guards = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            foreach (var value in Items(request, "guards"))
            {
                var item = (Dictionary<string, object>)value;
                string source = FullPath(Value(item, "sourcePath"));
                if (guards.ContainsKey(source)) throw new InvalidDataException("Duplicate source guard.");
                guards.Add(source, Digest(Value(item, "sha256")));
            }
            if (guards.Count == 0 || guards.Count > 3) throw new InvalidDataException("Expected one to three collar source guards.");
            var allPaths = new HashSet<string>(guards.Keys, StringComparer.OrdinalIgnoreCase);
            if (!allPaths.Add(journalPath)) throw new InvalidDataException("Journal aliases a source file.");
            foreach (var value in Items(request, "files"))
            {
                var item = (Dictionary<string, object>)value;
                var target = new Target { Source = FullPath(Value(item, "sourcePath")), Stage = FullPath(Value(item, "stagedPath")), Backup = FullPath(Value(item, "backupPath")), Before = Digest(Value(item, "beforeSha256")), After = Digest(Value(item, "afterSha256")) };
                string guard;
                if (!guards.TryGetValue(target.Source, out guard) || guard != target.Before || targets.Any(t => String.Equals(t.Source, target.Source, StringComparison.OrdinalIgnoreCase))) throw new InvalidDataException("Each target must have one matching source guard.");
                if (!allPaths.Add(target.Stage) || !allPaths.Add(target.Backup)) throw new InvalidDataException("Source, stage, backup and journal paths must be distinct.");
                targets.Add(target);
            }
            if (targets.Count == 0 || targets.Count > 3) throw new InvalidDataException("Expected one to three collar update targets.");
            foreach (var guard in guards.OrderBy(x => x.Key, StringComparer.OrdinalIgnoreCase))
            {
                bool write = targets.Any(t => String.Equals(t.Source, guard.Key, StringComparison.OrdinalIgnoreCase));
                var stream = new FileStream(guard.Key, FileMode.Open, write ? FileAccess.ReadWrite : FileAccess.Read, FileShare.None);
                held.Add(guard.Key, stream); RequireHash(stream, guard.Value, guard.Key);
            }
            foreach (var target in targets)
            {
                target.StageStream = new FileStream(target.Stage, FileMode.Open, FileAccess.Read, FileShare.Read);
                RequireHash(target.StageStream, target.After, "Staged file " + target.Stage);
                if (target.StageStream.Length == 0) throw new IOException("A staged replacement is empty.");
            }
            journal = new FileStream(journalPath, FileMode.CreateNew, FileAccess.ReadWrite, FileShare.Read, 4096, FileOptions.WriteThrough);
            Journal(journal, "prepared", targets, "All source and staged hashes checked; no source changes yet.");
            foreach (var target in targets)
            {
                target.BackupStream = new FileStream(target.Backup, FileMode.CreateNew, FileAccess.ReadWrite, FileShare.Read, 65536, FileOptions.WriteThrough);
                Copy(held[target.Source], target.BackupStream);
                RequireHash(target.BackupStream, target.Before, "Backup " + target.Backup);
            }
            Journal(journal, "backed_up", targets, "All backups verified before the first source update.");
            foreach (var target in targets)
            {
                Journal(journal, "writing", targets, target.Source);
                attempted.Add(target); Copy(target.StageStream, held[target.Source]);
                if (AfterWriteForTests != null) AfterWriteForTests(attempted.Count);
                RequireHash(held[target.Source], target.After, "Updated source " + target.Source);
            }
            Journal(journal, "committed", targets, "All updated source hashes verified.");
            return new Dictionary<string, object> { { "ok", true }, { "state", "committed" }, { "journalPath", journalPath }, { "updatedFiles", targets.Select(t => t.Source).ToArray() }, { "backups", targets.Select(t => t.Backup).ToArray() } };
        }
        catch (Exception ex)
        {
            errors.Add(ex.Message);
            bool rollbackFailed = false;
            for (int i = attempted.Count - 1; i >= 0; i--)
            {
                var target = attempted[i];
                try { RequireHash(target.BackupStream, target.Before, "Rollback backup"); Copy(target.BackupStream, held[target.Source]); RequireHash(held[target.Source], target.Before, "Restored source"); }
                catch (Exception restore) { rollbackFailed = true; errors.Add("Restore failed for " + target.Source + ": " + restore.Message); }
            }
            string state = rollbackFailed ? "recovery_required" : attempted.Count > 0 ? "rolled_back" : "blocked";
            if (journal != null) { try { Journal(journal, state, targets, String.Join(" ", errors)); } catch (Exception log) { errors.Add("Journal update failed: " + log.Message); } }
            var result = Result(false, state, String.Join(" ", errors)); result["journalPath"] = journalPath; result["backups"] = targets.Where(t => t.BackupStream != null).Select(t => t.Backup).ToArray(); return result;
        }
        finally
        {
            if (journal != null) journal.Dispose();
            foreach (var target in targets) { if (target.StageStream != null) target.StageStream.Dispose(); if (target.BackupStream != null) target.BackupStream.Dispose(); }
            foreach (var stream in held.Values) stream.Dispose();
        }
    }
    private static void Copy(Stream source, FileStream destination)
    {
        source.Position = 0; destination.Position = 0; source.CopyTo(destination); destination.SetLength(source.Length); destination.Flush(true); destination.Position = 0; source.Position = 0;
    }
    private static void Journal(FileStream stream, string state, List<Target> targets, string message)
    {
        // Append-only records retain the last completed recovery step even if a later write fails.
        var entry = new { state = state, at = DateTime.UtcNow.ToString("o"), message = message, files = targets.Select(t => new { sourcePath = t.Source, stagedPath = t.Stage, backupPath = t.Backup, beforeSha256 = t.Before, afterSha256 = t.After }).ToArray() };
        byte[] bytes = Encoding.UTF8.GetBytes(Json.Serialize(entry) + "\n"); stream.Position = stream.Length; stream.Write(bytes, 0, bytes.Length); stream.Flush(true);
    }
}
