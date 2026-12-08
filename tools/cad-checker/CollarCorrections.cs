using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

// Pure review state: a preview token never survives a change of run, borehole,
// complete XYZ source or target file selection.
internal sealed class CollarCorrectionState
{
    public string RunPath { get; private set; }
    public string Profile { get; private set; }
    public string Bore { get; private set; }
    public string Source { get; private set; }
    public string[] Targets { get; private set; }
    public string Token { get; private set; }
    public bool Reviewed { get; private set; }
    private bool previewAllowed;
    public CollarCorrectionState() { Clear(); }
    public void Clear() { RunPath=""; Profile=""; Bore=""; Source=""; Targets=new string[0]; InvalidatePreview(); }
    public void Bind(string runPath,string profile) { Clear(); RunPath=runPath??""; Profile=profile??""; }
    private static bool Role(string value) { return value=="survey" || value=="master" || value=="cad"; }
    public void Choose(string bore,string source,IEnumerable<string> targets)
    {
        string[] next=(targets??new string[0]).Distinct().OrderBy(x=>x).ToArray();
        if (Bore==bore && Source==source && Targets.SequenceEqual(next)) return;
        Bore=bore??""; Source=source??""; Targets=next; InvalidatePreview();
    }
    public bool CanPreview { get { return RunPath!="" && (Profile=="ironbark" || Profile=="carborough") && Bore!="" && Role(Source) && Targets.Length>0 && Targets.All(t=>Role(t) && t!=Source); } }
    public bool CanApply { get { return CanPreview && previewAllowed && Token!="" && Reviewed; } }
    public void InvalidatePreview() { Token=""; Reviewed=false; previewAllowed=false; }
    public void Preview(string token,bool allowed) { InvalidatePreview(); if (CanPreview && allowed && Regex.IsMatch(token??"","^[a-fA-F0-9]{64}$")) { Token=token; previewAllowed=true; } }
    public void Review(bool reviewed) { Reviewed=reviewed && previewAllowed && Token!=""; }
    public static bool NeedsReview(Dictionary<string,object> row)
    {
        if(row==null || !String.Equals(CheckerForm.TextOf(row,"status").Trim(),"PASS",StringComparison.OrdinalIgnoreCase))return true;
        var sources=CheckerForm.ObjectOf(row,"sources");
        var coordinates=new List<double[]>();
        foreach(string role in new string[]{"survey","master","cad"})
        {
            var source=CheckerForm.ObjectOf(sources,role); object ready,xyz;
            if(!source.TryGetValue("ready",out ready)||!Object.Equals(ready,true))return true;
            if(!source.TryGetValue("xyz",out xyz)||!(xyz is System.Collections.IEnumerable)||xyz is string)return true;
            var values=new List<double>();
            foreach(object value in (System.Collections.IEnumerable)xyz) { double number;if(!CollarXlsPatch.FiniteNumber(value,out number))return true;values.Add(number); }
            if(values.Count!=3)return true; coordinates.Add(values.ToArray());
        }
        for(int axis=0;axis<3;axis++)
            if(coordinates.Max(x=>x[axis])-coordinates.Min(x=>x[axis])>0.010000001)return true;
        return false;
    }
    public Dictionary<string,object> Request(string action)
    {
        var result=new Dictionary<string,object> { {"action",action},{"runPath",RunPath},{"profile",Profile} };
        if (action=="preview") { if (!CanPreview) throw new InvalidOperationException("Choose the source and target files first."); result["selection"]=new Dictionary<string,object>{{"bore",Bore},{"source",Source},{"targets",Targets}}; }
        else if (action=="apply") { if (!CanApply) throw new InvalidOperationException("Review the current preview before applying."); result["token"]=Token; }
        else if (action!="list") throw new InvalidOperationException("Unknown correction action.");
        return result;
    }
}

internal sealed class CollarCorrectionsPanel : UserControl
{
    private readonly CollarCorrectionState state=new CollarCorrectionState();
    private readonly Func<Dictionary<string,object>,Task<Dictionary<string,object>>> invoke;
    private readonly Func<Task<bool>> rerun;
    private readonly string settingsRoot;
    private readonly DataGridView holes=new DataGridView(), preview=new DataGridView();
    private readonly Button loadButton=new Button(), previewButton=new Button(), applyButton=new Button(), receiptButton=new Button();
    private readonly CheckBox reviewed=new CheckBox();
    private readonly CheckBox needsReviewOnly=new CheckBox { Text="Needs review only",Checked=true };
    private readonly Label auditLabel=new Label(), status=new Label(), previewLabel=new Label();
    private readonly TextBox search=new TextBox();
    private readonly ToolTip tips=new ToolTip();
    private string lastReceipt="";
    private bool loadingRows, selectionAllowed, waitingForRerun, rerunObservedRunning, applying;
    public bool Busy { get; private set; }
    public event EventHandler BusyChanged;

    public CollarCorrectionsPanel(Func<Dictionary<string,object>,Task<Dictionary<string,object>>> command,Func<Task<bool>> runAudit,string settings)
    {
        invoke=command; rerun=runAudit; settingsRoot=settings;
        BackColor=CheckerForm.Paper; ForeColor=CheckerForm.Ink; Font=new Font("Segoe UI",9F);
        var layout=new TableLayoutPanel { Dock=DockStyle.Fill,ColumnCount=1,RowCount=9,Padding=new Padding(20,14,20,12) };
        layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100));
        foreach (float size in new float[]{38,40,28,43}) layout.RowStyles.Add(new RowStyle(SizeType.Absolute,size));
        layout.RowStyles.Add(new RowStyle(SizeType.Percent,55)); layout.RowStyles.Add(new RowStyle(SizeType.Absolute,27));
        layout.RowStyles.Add(new RowStyle(SizeType.Percent,45)); layout.RowStyles.Add(new RowStyle(SizeType.Absolute,32)); layout.RowStyles.Add(new RowStyle(SizeType.Absolute,70));
        layout.Controls.Add(new Label { Text="Fix collars",AutoSize=true,Font=new Font("Segoe UI",20F,FontStyle.Bold),ForeColor=CheckerForm.Ink,Margin=new Padding(0) },0,0);
        layout.Controls.Add(new Label { Text="Select one hole, choose its correct XYZ source and the files to update. Preview the exact changes before applying.",Dock=DockStyle.Fill,ForeColor=CheckerForm.Muted,Margin=new Padding(0),UseMnemonic=false },0,1);
        var auditRow=new TableLayoutPanel { Dock=DockStyle.Fill,ColumnCount=4,RowCount=1,Margin=new Padding(0) };
        auditRow.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100)); auditRow.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute,145)); auditRow.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute,67)); auditRow.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute,180));
        auditLabel.Dock=DockStyle.Fill; auditLabel.AutoEllipsis=true; auditLabel.ForeColor=CheckerForm.Muted; auditLabel.Margin=new Padding(0); auditRow.Controls.Add(auditLabel,0,0);
        needsReviewOnly.Dock=DockStyle.Fill; needsReviewOnly.Margin=new Padding(0); auditRow.Controls.Add(needsReviewOnly,1,0);
        auditRow.Controls.Add(new Label { Text="Find hole",Dock=DockStyle.Fill,TextAlign=ContentAlignment.MiddleLeft,ForeColor=CheckerForm.Muted,Margin=new Padding(0) },2,0);
        search.Dock=DockStyle.Fill; search.Margin=new Padding(0,0,0,3); auditRow.Controls.Add(search,3,0); layout.Controls.Add(auditRow,0,2);
        search.TextChanged+=delegate { if(!Busy&&!loadingRows)FilterHoles(); };
        needsReviewOnly.CheckedChanged+=delegate { if(!Busy&&!loadingRows)FilterHoles(); };
        var actions=new FlowLayoutPanel { Dock=DockStyle.Fill,WrapContents=false,Margin=new Padding(0) };
        Style(loadButton,"Load collars",false); Style(previewButton,"Preview changes",false); Style(applyButton,"Apply reviewed changes",true); Style(receiptButton,"Open last receipt",false);
        actions.Controls.AddRange(new Control[]{loadButton,previewButton,applyButton,receiptButton}); layout.Controls.Add(actions,0,3);
        Grid(holes); holes.ReadOnly=false; holes.RowTemplate.Height=66; holes.DefaultCellStyle.WrapMode=DataGridViewTriState.True;
        AddText(holes,"bore","Borehole",10); AddText(holes,"survey","Survey XYZ",17); AddText(holes,"master","Master XYZ",17); AddText(holes,"cad","CAD POINT XYZ",17);
        var source=new DataGridViewComboBoxColumn { Name="source",HeaderText="Use XYZ from",FillWeight=12,FlatStyle=FlatStyle.Flat,DisplayStyle=DataGridViewComboBoxDisplayStyle.DropDownButton };
        source.Items.AddRange(new object[]{"","Survey","Master","CAD"}); holes.Columns.Add(source);
        foreach (string role in new string[]{"survey","master","cad"}) holes.Columns.Add(new DataGridViewCheckBoxColumn { Name="target_"+role,HeaderText="Update "+Title(role),FillWeight=7,SortMode=DataGridViewColumnSortMode.NotSortable });
        AddText(holes,"availability","Availability",16); holes.Columns["availability"].DefaultCellStyle.Font=new Font("Segoe UI",8F);
        holes.CurrentCellDirtyStateChanged+=delegate { if (holes.IsCurrentCellDirty) holes.CommitEdit(DataGridViewDataErrorContexts.Commit); };
        holes.CellValueChanged+=delegate { if (!loadingRows) SelectionChanged(); };
        holes.SelectionChanged+=delegate { if (!loadingRows) SelectionChanged(); };
        holes.DataError+=delegate(object sender,DataGridViewDataErrorEventArgs e) { e.ThrowException=false; status.Text="Choose a listed source or target file."; };
        layout.Controls.Add(holes,0,4);
        previewLabel.Text="Change preview"; previewLabel.Dock=DockStyle.Fill; previewLabel.Font=new Font(Font,FontStyle.Bold); previewLabel.Margin=new Padding(0,7,0,0); layout.Controls.Add(previewLabel,0,5);
        Grid(preview); preview.ReadOnly=true; preview.RowTemplate.Height=30; preview.DefaultCellStyle.WrapMode=DataGridViewTriState.True; preview.AutoSizeRowsMode=DataGridViewAutoSizeRowsMode.AllCellsExceptHeaders;
        AddText(preview,"target","Target",9); AddText(preview,"path","File / cell",40); AddText(preview,"field","Field",10); AddText(preview,"before","Before",14); AddText(preview,"after","After",14); AddText(preview,"result","Review",13);
        layout.Controls.Add(preview,0,6);
        reviewed.Text="I have reviewed the listed file changes."; reviewed.AutoSize=true; reviewed.Margin=new Padding(0,7,0,0); reviewed.CheckedChanged+=delegate { state.Review(reviewed.Checked); UpdateActions(); }; layout.Controls.Add(reviewed,0,7);
        status.Dock=DockStyle.Fill; status.ForeColor=CheckerForm.Muted; status.UseMnemonic=false; status.Margin=new Padding(0,5,0,0); layout.Controls.Add(status,0,8); Controls.Add(layout);
        loadButton.Click+=async delegate { await LoadAsync(); }; previewButton.Click+=async delegate { await PreviewAsync(); }; applyButton.Click+=async delegate { await ApplyAsync(); };
        receiptButton.Click+=delegate { try { if (File.Exists(lastReceipt)) Process.Start(new ProcessStartInfo(lastReceipt) { UseShellExecute=true }); } catch (Exception error) { status.Text=error.Message; } };
        ClearAudit("Run QAQC or select a completed audit on the Audit tab.");
    }
    private static string Title(string value) { return value=="cad" ? "CAD" : value=="master" ? "Master" : "Survey"; }
    private static void Style(Button button,string text,bool primary) { button.Text=text; button.UseMnemonic=false; button.AutoSize=true; button.Height=34; button.Padding=new Padding(10,4,10,4); button.Margin=new Padding(0,0,8,0); button.FlatStyle=FlatStyle.Flat; button.FlatAppearance.BorderColor=CheckerForm.Line; button.BackColor=primary?CheckerForm.Green:Color.White; button.ForeColor=primary?Color.White:CheckerForm.Ink; button.Font=new Font("Segoe UI",9F,FontStyle.Bold); }
    private static void Grid(DataGridView grid) { grid.Dock=DockStyle.Fill; grid.Margin=new Padding(0); grid.BackgroundColor=Color.White; grid.BorderStyle=BorderStyle.FixedSingle; grid.GridColor=CheckerForm.Line; grid.RowHeadersVisible=false; grid.AllowUserToAddRows=false; grid.AllowUserToDeleteRows=false; grid.AllowUserToResizeRows=false; grid.MultiSelect=false; grid.SelectionMode=DataGridViewSelectionMode.FullRowSelect; grid.AutoSizeColumnsMode=DataGridViewAutoSizeColumnsMode.Fill; grid.EnableHeadersVisualStyles=false; grid.ColumnHeadersDefaultCellStyle.BackColor=Color.FromArgb(237,243,238); grid.ColumnHeadersDefaultCellStyle.ForeColor=CheckerForm.Green; grid.ColumnHeadersHeight=42; grid.DefaultCellStyle.Font=new Font("Segoe UI",8.5F); grid.DefaultCellStyle.SelectionBackColor=Color.FromArgb(225,236,228); grid.DefaultCellStyle.SelectionForeColor=CheckerForm.Ink; grid.DefaultCellStyle.Padding=new Padding(4,1,3,1); grid.CellToolTipTextNeeded+=delegate(object sender,DataGridViewCellToolTipTextNeededEventArgs e){if(e.RowIndex>=0&&e.ColumnIndex>=0){var cell=grid.Rows[e.RowIndex].Cells[e.ColumnIndex];e.ToolTipText=cell.ToolTipText!=""?cell.ToolTipText:Convert.ToString(cell.Value);}}; }
    private static void AddText(DataGridView grid,string name,string heading,float weight) { grid.Columns.Add(new DataGridViewTextBoxColumn { Name=name,HeaderText=heading,FillWeight=weight,ReadOnly=true,SortMode=DataGridViewColumnSortMode.NotSortable }); }
    private static bool Yes(Dictionary<string,object> obj,string name) { object value; return obj.TryGetValue(name,out value) && Object.Equals(value,true); }
    private static object Raw(Dictionary<string,object> obj,string name) { object value; return obj.TryGetValue(name,out value)?value:null; }
    private static void RequireResult(Dictionary<string,object> result,string action)
    {
        if(!Yes(result,"ok") || CheckerForm.TextOf(result,"action")!=action)
            throw new IOException(CheckerForm.TextOf(result,"message")!=""?CheckerForm.TextOf(result,"message"):"The worker did not return a verified "+action+" result.");
    }
    private static string Value(object value) { if(value==null)return "—"; var number=value as IFormattable; return number==null?Convert.ToString(value):number.ToString(null,CultureInfo.InvariantCulture); }
    private static string SourceText(Dictionary<string,object> source)
    {
        var xyz=Raw(source,"xyz") as System.Collections.IEnumerable; var values=new List<string>();
        if(xyz!=null && !(xyz is string))foreach(object v in xyz)values.Add(Value(v));
        if(values.Count!=3)return CheckerForm.TextOf(source,"reason")!=""?CheckerForm.TextOf(source,"reason"):"Not available";
        return "E "+values[0]+"\nN "+values[1]+"\nRL "+values[2];
    }
    public void BindAudit(string runPath,string profile,string generatedAt)
    {
        if (state.RunPath==runPath && state.Profile==profile) return;
        string previousStatus=status.Text; bool retainOutcome=lastReceipt!="" && previousStatus.StartsWith("Files ",StringComparison.Ordinal);
        ClearAudit("Load the selected audit's collars to review corrections.");
        if (String.IsNullOrWhiteSpace(runPath) || !Path.IsPathRooted(runPath)) return;
        state.Bind(runPath,profile); auditLabel.Text=(profile=="carborough"?"Carborough Downs":"Ironbark")+" · "+Path.GetFileName(runPath)+" · "+generatedAt; if(retainOutcome)status.Text=previousStatus; UpdateActions();
    }
    public void ClearAudit(string message)
    {
        state.Clear(); selectionAllowed=false; loadingRows=true; holes.Rows.Clear(); search.Text=""; needsReviewOnly.Checked=true; loadingRows=false; ClearPreview();
        auditLabel.Text=message; if (!waitingForRerun) status.Text=message; UpdateActions();
    }
    private void ClearPreview() { state.InvalidatePreview(); reviewed.Checked=false; preview.Rows.Clear(); previewLabel.Text="Change preview"; UpdateActions(); }
    private void SetBusy(bool value) { Busy=value; UpdateActions(); if(BusyChanged!=null)BusyChanged(this,EventArgs.Empty); }
    private void UpdateActions()
    {
        loadButton.Enabled=!Busy && state.RunPath!=""; holes.Enabled=!Busy; search.Enabled=!Busy; needsReviewOnly.Enabled=!Busy; previewButton.Enabled=!Busy && selectionAllowed && state.CanPreview;
        reviewed.Enabled=!Busy && state.Token!=""; applyButton.Enabled=!Busy && selectionAllowed && state.CanApply;
        receiptButton.Enabled=!Busy && lastReceipt!="" && File.Exists(lastReceipt);
    }
    private void SelectionChanged()
    {
        if (Busy) return;
        var row=holes.CurrentRow; if(row==null) { state.Choose("","",new string[0]); selectionAllowed=false; ClearPreview(); return; }
        var data=row.Tag as Dictionary<string,object>; if(data==null)return;
        string source=Convert.ToString(row.Cells["source"].Value).ToLowerInvariant();
        var targets=new List<string>();
        foreach(string role in new string[]{"survey","master","cad"}) if(Object.Equals(row.Cells["target_"+role].Value,true))targets.Add(role);
        string oldToken=state.Token; state.Choose(CheckerForm.TextOf(data,"bore"),source,targets);
        var sourceInfo=CheckerForm.ObjectOf(CheckerForm.ObjectOf(data,"sources"),source);
        var targetInfo=CheckerForm.ObjectOf(data,"targets");
        selectionAllowed=Yes(sourceInfo,"ready") && targets.All(role=>Yes(CheckerForm.ObjectOf(targetInfo,role),"writable"));
        if (oldToken!="" && state.Token=="") ClearPreview();
        if (source!="" && !Yes(sourceInfo,"ready")) status.Text=CheckerForm.TextOf(sourceInfo,"reason");
        else if (targets.Contains(source)) status.Text="The source provides the full XYZ set; choose only the other files as update targets.";
        else status.Text="Source XYZ values are copied together as recorded. Review their source reference and the exact file changes.";
        UpdateActions();
    }
    private void FilterHoles()
    {
        string term=search.Text.Trim(); loadingRows=true;
        holes.CurrentCell=null;
        int shown=0;
        foreach(DataGridViewRow row in holes.Rows)
        {
            bool match=term==""||Convert.ToString(row.Cells["bore"].Value).IndexOf(term,StringComparison.OrdinalIgnoreCase)>=0;
            row.Visible=match && (!needsReviewOnly.Checked || CollarCorrectionState.NeedsReview(row.Tag as Dictionary<string,object>));
            if(row.Visible)shown++;
        }
        loadingRows=false; state.Choose("","",new string[0]); selectionAllowed=false; ClearPreview();
        status.Text=shown+" of "+holes.Rows.Count+" collars shown. Select a hole to review its source and target files.";
    }
    private async Task LoadAsync()
    {
        if(Busy||state.RunPath=="")return;
        SetBusy(true); ClearPreview(); status.Text="Reading verified collar evidence and file availability…";
        bool loaded=false;
        try
        {
            var result=await invoke(state.Request("list"));
            RequireResult(result,"list");
            if(CheckerForm.TextOf(result,"profile")!=state.Profile)throw new IOException("The collar list belongs to a different site.");
            loadingRows=true; holes.Rows.Clear();
            foreach(var data in CheckerForm.AsObjects(Raw(result,"rows")))
            {
                var sources=CheckerForm.ObjectOf(data,"sources"); var targets=CheckerForm.ObjectOf(data,"targets");
                int index=holes.Rows.Add(CheckerForm.TextOf(data,"bore"),SourceText(CheckerForm.ObjectOf(sources,"survey")),SourceText(CheckerForm.ObjectOf(sources,"master")),SourceText(CheckerForm.ObjectOf(sources,"cad")),"",false,false,false,"");
                var row=holes.Rows[index]; row.Tag=data; var reasons=new List<string>();
                row.Cells["bore"].ToolTipText=CheckerForm.TextOf(data,"bore")+" · "+CheckerForm.TextOf(data,"status");
                foreach(string role in new string[]{"survey","master","cad"})
                {
                    var src=CheckerForm.ObjectOf(sources,role); var target=CheckerForm.ObjectOf(targets,role);
                    row.Cells["target_"+role].ReadOnly=!Yes(target,"writable");
                    if(!Yes(target,"writable"))reasons.Add(Title(role)+": "+CheckerForm.TextOf(target,"reason"));
                    if(!Yes(src,"ready") && CheckerForm.TextOf(src,"reason")!="")reasons.Add(Title(role)+" source: "+CheckerForm.TextOf(src,"reason"));
                    row.Cells[role].ToolTipText=SourceText(src)+"\nDatum: "+(CheckerForm.TextOf(src,"datum")==""?"Not recorded in this audit":CheckerForm.TextOf(src,"datum"))+"\n"+CheckerForm.TextOf(src,"path")+"\n"+CheckerForm.TextOf(src,"reason");
                }
                row.Cells["availability"].Value=reasons.Count==0?"Available":String.Join("\n",reasons);
            }
            loaded=true; status.Text=holes.Rows.Count+" collars loaded. Choose a source and the target files for one hole.";
        }
        catch(Exception error) { status.Text="Collars could not load: "+error.Message; }
        finally { loadingRows=false; SetBusy(false); if(loaded)FilterHoles(); }
    }
    private async Task PreviewAsync()
    {
        if(Busy||!selectionAllowed||!state.CanPreview)return;
        SetBusy(true); ClearPreview(); status.Text="Checking source freshness, cells and target files…";
        try
        {
            var result=await invoke(state.Request("preview"));
            RequireResult(result,"preview");
            foreach(var change in CheckerForm.AsObjects(Raw(result,"changes")))
            {
                string where=CheckerForm.TextOf(change,"path"),cell=CheckerForm.TextOf(change,"cell"),sheet=CheckerForm.TextOf(change,"sheet"),handle=CheckerForm.TextOf(change,"handle");
                if(sheet!=""||cell!="")where+=" · "+sheet+" "+cell; if(handle!="")where+=" · POINT "+handle;
                preview.Rows.Add(Title(CheckerForm.TextOf(change,"target")),where,CheckerForm.TextOf(change,"field"),Value(Raw(change,"before")),Value(Raw(change,"after")),"Proposed");
            }
            var blocked=Raw(result,"blocked") as System.Collections.IEnumerable;
            if(blocked!=null && !(blocked is string))foreach(object reason in blocked)preview.Rows.Add("Blocked",Convert.ToString(reason), "", "", "","Blocked");
            state.Preview(CheckerForm.TextOf(result,"token"),Yes(result,"can_apply") && preview.Rows.Count>0);
            previewLabel.Text="Change preview · "+state.Bore+" · source "+Title(state.Source);
            status.Text=state.Token!=""?"Review every file, cell and before/after value. Tick the review box to enable Apply.":"No changes can be applied. Review the blocked reasons above.";
        }
        catch(Exception error) { status.Text="Preview could not complete: "+error.Message; }
        finally { SetBusy(false); }
    }
    private async Task ApplyAsync()
    {
        if(Busy||!selectionAllowed||!state.CanApply)return;
        SetBusy(true); applying=true; status.Text="Applying the reviewed changes with source checks and verified backups…";
        bool applied=false;
        try
        {
            var result=await invoke(state.Request("apply"));
            // Retain the result before clearing choices or starting a new audit.
            string receipts=Path.Combine(settingsRoot,"correction-receipts"); Directory.CreateDirectory(receipts);
            lastReceipt=Path.Combine(receipts,DateTime.UtcNow.ToString("yyyyMMddTHHmmssfff")+"_"+Guid.NewGuid().ToString("N")+".json");
            File.WriteAllText(lastReceipt,new JavaScriptSerializer { MaxJsonLength=16*1024*1024 }.Serialize(result),new UTF8Encoding(false));
            RequireResult(result,"apply");
            if(CheckerForm.TextOf(result,"profile")!=state.Profile || CheckerForm.TextOf(result,"token")!=state.Token)
                throw new IOException("The update result does not match the reviewed preview. Inspect its retained receipt before continuing.");
            applied=true; waitingForRerun=true; rerunObservedRunning=false;
            state.InvalidatePreview(); reviewed.Checked=false;
            status.Text="Source files updated. Receipt saved. Starting fresh QAQC…";
        }
        catch(Exception error) { state.InvalidatePreview(); reviewed.Checked=false; status.Text="The update did not return a retained success receipt: "+error.Message+" Review correction history before retrying."; }
        finally { applying=false; SetBusy(false); }
        if(applied)
        {
            bool started=await rerun();
            if(!started) { waitingForRerun=false; status.Text="Files were updated and the receipt is saved, but the QAQC rerun could not start. Run the audit again from the Audit tab."; }
        }
    }
    public void AuditStatus(string value,string message)
    {
        if(!waitingForRerun||applying)return;
        if(value=="failed" && rerunObservedRunning) { waitingForRerun=false; status.Text="Files were updated; the QAQC rerun failed. "+message+" The correction receipt is saved."; }
        else if(value=="complete" && rerunObservedRunning) { waitingForRerun=false; status.Text="Files updated and fresh QAQC completed. Open the Audit tab for results and DrillOps sync status. The receipt remains available."; }
        else if(value=="running") { rerunObservedRunning=true; status.Text="Files updated; fresh QAQC is running. The correction receipt is saved."; }
    }
    protected override void Dispose(bool disposing) { if(disposing)tips.Dispose(); base.Dispose(disposing); }
}
