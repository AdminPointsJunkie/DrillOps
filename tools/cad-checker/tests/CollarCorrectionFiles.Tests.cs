using System;
using System.Collections.Generic;
using System.IO;
using System.Security.Cryptography;

internal static class CollarCorrectionFilesTests
{
    private static int assertions;
    private static void Assert(bool value, string message) { assertions++; if (!value) throw new Exception(message); }
    private static string Hash(string path) { using (var s = File.OpenRead(path)) using (var sha = SHA256.Create()) return BitConverter.ToString(sha.ComputeHash(s)).Replace("-", "").ToLowerInvariant(); }
    private static Dictionary<string, object> Map(params object[] pairs) { var d = new Dictionary<string, object>(); for (int i = 0; i < pairs.Length; i += 2) d.Add((string)pairs[i], pairs[i + 1]); return d; }
    private static Dictionary<string, object> Request(string root, string suffix)
    {
        var guards = new List<object>(); var files = new List<object>();
        for (int i = 0; i < 3; i++)
        {
            string source = Path.Combine(root, "source" + i + ".bin"); guards.Add(Map("sourcePath", source, "sha256", Hash(source)));
            if (i < 2) files.Add(Map("sourcePath", source, "stagedPath", Path.Combine(root, "stage" + i + ".bin"), "backupPath", Path.Combine(root, "backup" + i + suffix + ".bin"), "beforeSha256", Hash(source), "afterSha256", Hash(Path.Combine(root, "stage" + i + ".bin"))));
        }
        return Map("journalPath", Path.Combine(root, "journal" + suffix + ".jsonl"), "guards", guards, "files", files);
    }
    private static void Original(string root)
    {
        for (int i = 0; i < 3; i++) File.WriteAllText(Path.Combine(root, "source" + i + ".bin"), "original-longer-value-" + i);
        for (int i = 0; i < 2; i++) File.WriteAllText(Path.Combine(root, "stage" + i + ".bin"), "new-" + i);
    }
    private static void OriginalIntact(string root) { for (int i = 0; i < 3; i++) Assert(File.ReadAllText(Path.Combine(root, "source" + i + ".bin")) == "original-longer-value-" + i, "Source unexpectedly changed: " + i); }
    private static int Main()
    {
        string root = Path.Combine(Path.GetTempPath(), "DrillOps-collar-files-test-" + Guid.NewGuid().ToString("N")); Directory.CreateDirectory(root);
        try
        {
            Original(root); var success = CollarCorrectionFiles.CommitRequest(Request(root, "success"));
            Assert((bool)success["ok"] && (string)success["state"] == "committed", "Commit failed");
            for (int i = 0; i < 2; i++) { Assert(File.ReadAllText(Path.Combine(root, "source" + i + ".bin")) == "new-" + i, "Replacement failed"); Assert(File.ReadAllText(Path.Combine(root, "backup" + i + "success.bin")) == "original-longer-value-" + i, "Backup wrong"); }
            Assert(File.ReadAllText(Path.Combine(root, "source2.bin")) == "original-longer-value-2", "Guard changed");
            Assert(File.ReadAllLines(Path.Combine(root, "journalsuccess.jsonl")).Length == 5, "Journal steps missing");

            Original(root); var drift = Request(root, "drift"); File.AppendAllText(Path.Combine(root, "source2.bin"), "changed");
            var blocked = CollarCorrectionFiles.CommitRequest(drift); Assert(!(bool)blocked["ok"] && (string)blocked["state"] == "blocked", "Guard drift allowed"); Assert(!File.Exists(Path.Combine(root, "backup0drift.bin")), "Drift created backups");

            Original(root); var changedStage = Request(root, "stage"); File.AppendAllText(Path.Combine(root, "stage1.bin"), "changed");
            blocked = CollarCorrectionFiles.CommitRequest(changedStage); Assert(!(bool)blocked["ok"], "Staged drift allowed"); OriginalIntact(root);

            Original(root); var lockedRequest = Request(root, "locked");
            using (var locked = new FileStream(Path.Combine(root, "source1.bin"), FileMode.Open, FileAccess.Read, FileShare.Read)) { blocked = CollarCorrectionFiles.CommitRequest(lockedRequest); Assert(!(bool)blocked["ok"], "Locked source allowed"); }
            OriginalIntact(root);

            Original(root); var existingBackup = Request(root, "exists"); File.WriteAllText(Path.Combine(root, "backup1exists.bin"), "keep");
            blocked = CollarCorrectionFiles.CommitRequest(existingBackup); Assert(!(bool)blocked["ok"], "Existing backup overwritten"); Assert(File.ReadAllText(Path.Combine(root, "backup1exists.bin")) == "keep", "Backup changed"); OriginalIntact(root);

            Original(root); var rollback = Request(root, "rollback"); CollarCorrectionFiles.AfterWriteForTests = count => { if (count == 2) throw new IOException("Injected second-file failure"); };
            blocked = CollarCorrectionFiles.CommitRequest(rollback); CollarCorrectionFiles.AfterWriteForTests = null;
            Assert(!(bool)blocked["ok"] && (string)blocked["state"] == "rolled_back", "Rollback not reported"); OriginalIntact(root);
            Assert(File.ReadAllText(Path.Combine(root, "journalrollback.jsonl")).Contains("rolled_back"), "Rollback not journalled");

            Original(root); var stageLocked = Request(root, "stageLocked");
            using (var locked = new FileStream(Path.Combine(root, "stage1.bin"), FileMode.Open, FileAccess.ReadWrite, FileShare.ReadWrite)) { blocked = CollarCorrectionFiles.CommitRequest(stageLocked); Assert(!(bool)blocked["ok"], "Stage open for writing allowed"); } OriginalIntact(root);

            Original(root); var duplicate = Request(root, "duplicate"); ((List<object>)duplicate["files"]).Add(((List<object>)duplicate["files"])[0]);
            blocked = CollarCorrectionFiles.CommitRequest(duplicate); Assert(!(bool)blocked["ok"], "Duplicate target allowed"); OriginalIntact(root);

            var check = CollarCorrectionFiles.CheckRequest(Map("files", new object[] { Path.Combine(root, "source0.bin"), Path.Combine(root, "source1.bin") })); Assert((bool)check["ok"], "Availability check failed");
            string readOnlySource = Path.Combine(root, "source2.bin"); File.SetAttributes(readOnlySource, FileAttributes.ReadOnly);
            try { check = CollarCorrectionFiles.CheckRequest(Map("files", new object[] { readOnlySource }, "readOnlyFiles", new object[] { readOnlySource })); Assert((bool)check["ok"], "Read-only authority source was refused"); }
            finally { File.SetAttributes(readOnlySource, FileAttributes.Normal); }
            var alias = Request(root, "alias"); ((Dictionary<string, object>)((List<object>)alias["files"])[0])["stagedPath"] = Path.Combine(root, "source2.bin");
            blocked = CollarCorrectionFiles.CommitRequest(alias); Assert(!(bool)blocked["ok"], "Stage aliases a source"); OriginalIntact(root);
            var traversal = Request(root, "traversal"); traversal["journalPath"] = Path.Combine(root, "..", "escaped.jsonl");
            blocked = CollarCorrectionFiles.CommitRequest(traversal); Assert(!(bool)blocked["ok"], "Unresolved traversal allowed");
            var ads = Request(root, "ads"); ads["journalPath"] = Path.Combine(root, "source0.bin:journal");
            blocked = CollarCorrectionFiles.CommitRequest(ads); Assert(!(bool)blocked["ok"], "Alternate stream allowed");
            for (int i = 0; i < 3; i++) using (var available = new FileStream(Path.Combine(root, "source" + i + ".bin"), FileMode.Open, FileAccess.ReadWrite, FileShare.None)) Assert(available.Length > 0, "File handle retained");
            Console.WriteLine("PASS: " + assertions + " native collar file assertions"); return 0;
        }
        catch (Exception ex) { Console.Error.WriteLine(ex); return 1; }
        finally
        {
            CollarCorrectionFiles.AfterWriteForTests = null;
            string verified = Path.GetFullPath(root); string temp = Path.GetFullPath(Path.GetTempPath());
            if (verified.StartsWith(temp, StringComparison.OrdinalIgnoreCase) && Path.GetFileName(verified).StartsWith("DrillOps-collar-files-test-", StringComparison.Ordinal)) Directory.Delete(verified, true);
        }
    }
}
