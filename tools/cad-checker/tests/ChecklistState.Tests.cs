using System;
using System.Collections.Generic;

internal static class ChecklistStateTests
{
    private static int assertions;
    private static void Check(bool condition, string name) { assertions++; if (!condition) throw new Exception(name); }
    private static void All(ChecklistState state, ChecklistMark mark, string name) { for (int i = 0; i < 12; i++) Check(state.Mark(i) == mark, name + " item " + i); }
    private static void Tails(ChecklistState state, ChecklistMark mark, string name) { for (int i = 12; i < 18; i++) Check(state.Mark(i) == mark, name + " tail item " + i); }
    public static int Main()
    {
        try
        {
            var state = new ChecklistState();
            All(state, ChecklistMark.Empty, "pre-run empty");
            state.ApplyStatus("complete", false, "ironbark", 12, 5);
            All(state, ChecklistMark.Empty, "unverified completion empty");
            state.ApplyStatus("complete", true, "ironbark", 12, 5);
            All(state, ChecklistMark.Performed, "verified run performed even when findings include exceptions");
            Check(state.Labels[6] == "Highest gas sample available", "Ironbark wording");
            state.BeginRun("ironbark"); All(state, ChecklistMark.Empty, "new run clears completion");
            state.ApplyStatus("complete", true, "ironbark", 12, 5); All(state, ChecklistMark.Empty, "late previous completion ignored");
            state.ApplyStatus("running", false, "ironbark", 0, 0); All(state, ChecklistMark.Empty, "running empty");
            state.Disconnected(); All(state, ChecklistMark.Empty, "disconnect does not mark unfinished work performed");
            state.ApplyStatus("running", false, "ironbark", 0, 0);
            state.ApplyStatus("complete", true, "ironbark", 12, 5); All(state, ChecklistMark.Performed, "completed run after running");
            state.ApplyStatus("failed", false, "ironbark", 12, 5); All(state, ChecklistMark.Empty, "audit failure clears");
            state.SelectHistory(true, "carborough", 8, 6); All(state, ChecklistMark.Performed, "selected verified history");
            Check(state.Labels[6] == "Weighted-average gas available", "history site controls gas wording");
            state.ApplyStatus("failed", false, "ironbark", 0, 0); Check(state.HistorySelected && state.Verified, "same failed current poll preserves subsequently selected completed history");
            state.ApplyStatus("idle", false, "ironbark", 0, 0); Check(state.Profile == "carborough" && state.Verified, "idle polling preserves completed CD history");
            state.ApplyStatus("complete", true, "ironbark", 12, 5); Check(state.Profile == "carborough" && state.HistorySelected, "current complete polling preserves selected history");
            state.Disconnected(); Check(state.Verified, "known completed history remains completed when connection ends");
            state.Reset("ironbark"); All(state, ChecklistMark.Empty, "site switch clears");
            state.SelectHistory(false, "carborough", 4, 6); All(state, ChecklistMark.Empty, "unverified history empty");
            state.SelectHistory(true, "carborough", 0, 0);
            for (int i = 0; i < 12; i++) Check(state.Mark(i) == (i == 0 || i == 11 ? ChecklistMark.Performed : ChecklistMark.NotApplicable), "zero applicability " + i);
            state.SelectHistory(true, "ironbark", 1, 0);
            for (int i = 0; i < 12; i++) Check(state.Mark(i) == (i >= 6 && i <= 10 ? ChecklistMark.NotApplicable : ChecklistMark.Performed), "no gas records " + i);
            state.SelectHistory(true, "carborough", 0, 1);
            for (int i = 0; i < 12; i++) Check(state.Mark(i) == (i >= 1 && i <= 5 ? ChecklistMark.NotApplicable : ChecklistMark.Performed), "no collar records " + i);
            var completed = new Dictionary<string, object> { { "state", "complete" }, { "run_id", "fixture-run" }, { "summary", new Dictionary<string, object> { { "collar", new Dictionary<string, object> { { "total", 2 }, { "exceptions", 2 } } } } }, { "sync", new Dictionary<string, object> { { "ok", false }, { "message", "Waiting for upload" } } } };
            Check(ChecklistState.IsVerifiedCompletion(completed), "pending sync does not invalidate completed audit");
            ((Dictionary<string, object>)completed["sync"])["message"] = "HTTP 500: sync failed";
            Check(ChecklistState.IsVerifiedCompletion(completed), "failed sync does not invalidate completed audit");
            state.Reset("carborough"); state.ApplyStatus("complete", ChecklistState.IsVerifiedCompletion(completed), "carborough", 2, 2); All(state, ChecklistMark.Performed, "completed checks retain ticks despite sync failure and exceptions");
            completed["state"] = "failed"; Check(!ChecklistState.IsVerifiedCompletion(completed), "audit failure differs from sync failure");
            completed["state"] = "complete"; completed["run_id"] = ""; Check(!ChecklistState.IsVerifiedCompletion(completed), "missing run id unverified");
            Check(state.Labels.Length == 18 && state.Labels[15] == "Tail intersection easting (X)" && state.Labels[17] == "Tail intersection elevation (Z)", "six coal seam and XYZ checklist categories");
            var supportedTails = new Dictionary<string, object> { { "supported", true }, { "total", 6 }, { "passed", 0 }, { "exceptions", 6 }, { "workbook_errors", 1 } };
            var unsupportedTails = new Dictionary<string, object> { { "supported", false }, { "total", 6 }, { "passed", 6 }, { "reason", "No Carborough seam source configured" } };
            state.Reset("ironbark"); Tails(state, ChecklistMark.Empty, "tails await first run");
            state.ApplyStatus("complete", false, "ironbark", 1, 1, supportedTails); Tails(state, ChecklistMark.Empty, "unverified tail results cannot tick");
            state.ApplyStatus("complete", true, "ironbark", 1, 1, supportedTails); Tails(state, ChecklistMark.Performed, "tail exceptions and source issues do not erase executed coverage");
            state.Disconnected(); Tails(state, ChecklistMark.Performed, "completed tail results survive connection loss");
            state.BeginRun("ironbark"); Tails(state, ChecklistMark.Empty, "new run clears old tail marks");
            state.ApplyStatus("complete", true, "ironbark", 1, 1, supportedTails); Tails(state, ChecklistMark.Empty, "stale complete poll cannot restore old tail marks");
            state.ApplyStatus("running", false, "ironbark", 0, 0, supportedTails); Tails(state, ChecklistMark.Empty, "tails remain unticked while running");
            state.ApplyStatus("complete", true, "ironbark", 1, 1, supportedTails); Tails(state, ChecklistMark.Performed, "tail run completes");
            state.ApplyStatus("failed", false, "ironbark", 1, 1, supportedTails); Tails(state, ChecklistMark.Empty, "failed run clears tail coverage");
            state.SelectHistory(true, "ironbark", 1, 1); Tails(state, ChecklistMark.NotChecked, "old history never claims tail checks");
            state.SelectHistory(true, "carborough", 1, 1); Tails(state, ChecklistMark.NotChecked, "old CD history remains not checked");
            state.SelectHistory(true, "carborough", 1, 1, unsupportedTails); Tails(state, ChecklistMark.NotConfigured, "unsupported CD tails cannot be green even with stale counts");
            state.ApplyStatus("idle", false, "ironbark", 1, 1, supportedTails); Tails(state, ChecklistMark.NotConfigured, "selected CD history cannot adopt Ironbark coverage");
            state.Reset("carborough"); Tails(state, ChecklistMark.NotConfigured, "CD initially identifies missing tail configuration");
            state.SelectHistory(true, "ironbark", 1, 1, new Dictionary<string, object> { { "supported", true }, { "total", 0 }, { "workbook_errors", 1 } }); Tails(state, ChecklistMark.NotChecked, "unreadable source without rows is not no-applicable-data");
            state.SelectHistory(true, "ironbark", 1, 1, new Dictionary<string, object> { { "supported", true }, { "total", 0 }, { "workbook_errors", 0 } }); Tails(state, ChecklistMark.NotApplicable, "supported zero tail records are not applicable");
            state.SelectHistory(true, "ironbark", 1, 1, new Dictionary<string, object> { { "supported", "true" }, { "total", 6 } }); Tails(state, ChecklistMark.NotChecked, "malformed support flag cannot establish tail coverage");
            assertions += CollarCorrectionStateTests.Run();
            Console.WriteLine("Checklist and collar correction state tests passed: " + assertions + " assertions."); return 0;
        }
        catch (Exception error) { Console.Error.WriteLine(error.Message); return 1; }
    }
}
