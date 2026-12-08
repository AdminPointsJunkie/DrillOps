using System;
using System.Collections.Generic;
using System.IO;

internal static class CollarCorrectionStateTests
{
    private static int assertions;
    private static void Check(bool condition,string message) { assertions++;if(!condition)throw new Exception(message); }
    public static int Run()
    {
        assertions=0; var state=new CollarCorrectionState(); string token=new string('a',64);
        Check(!state.CanPreview&&!state.CanApply,"No correction run selected");
        state.Bind(@"C:\fixtures\run1","ironbark");
        Check(state.Source==""&&state.Targets.Length==0&&!state.CanPreview,"No source or target is preselected");
        state.Choose("IB458C","survey",new string[]{"master","cad"}); Check(state.CanPreview&&!state.CanApply,"Explicit source and target selection allows preview only");
        state.Review(true);Check(!state.CanApply,"Review without a preview is ineffective");
        state.Preview(token,false);state.Review(true);Check(!state.CanApply,"Blocked preview cannot apply");
        state.Preview("bad",true);state.Review(true);Check(!state.CanApply,"Invalid token cannot apply");
        state.Preview(token,true);Check(!state.CanApply,"Valid preview still needs review");
        state.Review(true);Check(state.CanApply,"Reviewed valid preview permits apply");
        var apply=state.Request("apply");Check(apply.ContainsKey("token")&&!apply.ContainsKey("selection"),"Apply uses only bound token, never fresh choices");
        var selection=(Dictionary<string,object>)state.Request("preview")["selection"];
        Check(selection.Count==3&&selection.ContainsKey("bore")&&selection.ContainsKey("source")&&selection.ContainsKey("targets"),"XYZ source is one complete unit, no per-axis mixing");
        state.Choose("IB458C","survey",new string[]{"cad","master"});Check(state.CanApply,"Equivalent target order retains reviewed preview");
        state.Choose("IB458C","survey",new string[]{"cad"});Check(state.Token==""&&!state.CanApply,"Target changes invalidate preview");
        state.Preview(token,true);state.Review(true);state.Choose("IB458C","master",new string[]{"cad"});Check(!state.CanApply,"Source changes invalidate preview");
        state.Preview(token,true);state.Review(true);state.Choose("IB458","master",new string[]{"cad"});Check(!state.CanApply,"Suffix-distinct hole change invalidates preview");
        state.Choose("IB458","master",new string[]{"master"});Check(!state.CanPreview,"Source cannot also be its own target");
        state.Choose("IB458","master",new string[]{"unknown"});Check(!state.CanPreview,"Unlisted targets rejected");
        state.Choose("IB458","unknown",new string[]{"survey"});Check(!state.CanPreview,"Unlisted source rejected");
        state.Choose("IB458","cad",new string[]{"survey"});state.Preview(token,true);state.Review(true);
        state.Bind(@"C:\fixtures\run2","ironbark");Check(!state.CanApply&&state.Source==""&&state.Targets.Length==0,"New audit clears stale choices");
        state.Choose("IB458","cad",new string[]{"survey"});state.Preview(token,true);state.Review(true);
        state.Bind(@"C:\fixtures\run3","carborough");Check(!state.CanApply&&state.Bore=="","Site/history change clears choices");
        double number;Check(CollarXlsPatch.FiniteNumber(0,out number)&&number==0,"Zero is a valid coordinate");
        Check(!CollarXlsPatch.FiniteNumber(Double.NaN,out number)&&!CollarXlsPatch.FiniteNumber(Double.PositiveInfinity,out number),"Nonfinite XLS coordinates rejected");
        Check(!CollarXlsPatch.FiniteNumber("1",out number)&&!CollarXlsPatch.FiniteNumber(true,out number),"Strings and bool are not numeric patches");
        Check(CollarXlsPatch.SameNumber(null,null)&&!CollarXlsPatch.SameNumber(0,null),"Blank and zero remain distinct");
        Check(CollarXlsPatch.SameNumber(123,123.0)&&!CollarXlsPatch.SameNumber(123,123.0001),"Old numeric values must agree exactly");
        string root=Path.Combine(Path.GetTempPath(),"DrillOps-fixture");
        Check(CollarXlsPatch.LocalTransactionPath(Path.Combine(root,"input.xls"),root)==Path.GetFullPath(Path.Combine(root,"input.xls")),"Local child transaction file accepted");
        bool escaped=false;try { CollarXlsPatch.LocalTransactionPath(Path.Combine(root,"..","outside.xls"),root); }catch(IOException){escaped=true;}
        Check(escaped,"Transaction path escape rejected");
        var row=ReadyRow(); Check(!CollarCorrectionState.NeedsReview(row),"PASS with available matching sources is hidden by review filter");
        row["status"]="FAIL"; Check(CollarCorrectionState.NeedsReview(row),"Audit exception remains visible");
        row["status"]="REVIEW"; Check(CollarCorrectionState.NeedsReview(row),"Audit review remains visible");
        row=ReadyRow(); Source(row,"master")["ready"]=false; Check(CollarCorrectionState.NeedsReview(row),"Unavailable source remains visible even with PASS status");
        row=ReadyRow(); CheckerForm.ObjectOf(CheckerForm.ObjectOf(row,"targets"),"master")["writable"]=false; Check(!CollarCorrectionState.NeedsReview(row),"Legacy target restrictions alone do not turn matching PASS data into a review finding");
        row=ReadyRow(); Source(row,"cad")["xyz"]=new object[]{100.001,200,300}; Check(!CollarCorrectionState.NeedsReview(row),"Sub-centimetre difference does not create a review exception");
        Source(row,"cad")["xyz"]=new object[]{100.01,200,300}; Check(!CollarCorrectionState.NeedsReview(row),"Exactly one centimetre remains within tolerance");
        Source(row,"cad")["xyz"]=new object[]{100.011,200,300}; Check(CollarCorrectionState.NeedsReview(row),"Coordinate difference exceeding one centimetre remains visible");
        row=ReadyRow(); Source(row,"master")["xyz"]=new object[]{100.006,200,300}; Source(row,"cad")["xyz"]=new object[]{99.994,200,300}; Check(CollarCorrectionState.NeedsReview(row),"Review compares every source pair, not only survey differences");
        row=ReadyRow(); Source(row,"master")["xyz"]=new object[]{100,200,300.1}; Check(CollarCorrectionState.NeedsReview(row),"RL differences remain visible");
        row=ReadyRow(); Source(row,"cad")["xyz"]=new object[]{100,200}; Check(CollarCorrectionState.NeedsReview(row),"Incomplete coordinate set remains visible");
        row=ReadyRow(); Source(row,"cad")["xyz"]=new object[]{100,Double.NaN,300}; Check(CollarCorrectionState.NeedsReview(row),"Invalid coordinate remains visible");
        Check(CollarCorrectionState.NeedsReview(null),"Missing row evidence cannot be hidden as a pass");
        return assertions;
    }
    private static Dictionary<string,object> Source(Dictionary<string,object> row,string role) { return CheckerForm.ObjectOf(CheckerForm.ObjectOf(row,"sources"),role); }
    private static Dictionary<string,object> ReadyRow()
    {
        var sources=new Dictionary<string,object>(); var targets=new Dictionary<string,object>();
        foreach(string role in new string[]{"survey","master","cad"}) { sources[role]=new Dictionary<string,object>{{"ready",true},{"xyz",new object[]{100,200,300}}}; targets[role]=new Dictionary<string,object>{{"writable",true}}; }
        return new Dictionary<string,object>{{"status","PASS"},{"sources",sources},{"targets",targets}};
    }
}
