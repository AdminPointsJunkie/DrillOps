using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.IO.Compression;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

[assembly: System.Reflection.AssemblyTitle("DrillOps CAD QAQC")]
[assembly: System.Reflection.AssemblyDescription("Ironbark and Carborough Downs collar and gas CAD checks")]
[assembly: System.Reflection.AssemblyCompany("DrillOps")]
[assembly: System.Reflection.AssemblyProduct("DrillOps CAD QAQC")]
[assembly: System.Reflection.AssemblyVersion("1.3.0.0")]

internal static class Program
{
    [STAThread]
    private static int Main(string[] args)
    {
        if (args.Length > 0)
        {
            if (args.Length == 3 && args[0] == "--convert-xls") return ExcelConverter.Convert(args[1], args[2]);
            if (args.Length == 2 && args[0] == "--patch-xls") return CollarXlsPatch.Run(args[1]);
            if (args.Length == 2 && args[0] == "--check-correction-locks") return CollarCorrectionFiles.CheckLocks(args[1]);
            if (args.Length == 2 && args[0] == "--commit-collar-files") return CollarCorrectionFiles.Commit(args[1]);
            Console.Error.WriteLine("Usage: DrillOps CAD QAQC.exe [--convert-xls INPUT.xls OUTPUT.xlsx | --patch-xls REQUEST.json | --check-correction-locks REQUEST.json | --commit-collar-files REQUEST.json]");
            return 2;
        }
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new CheckerForm());
        return 0;
    }
}

internal sealed class CheckerForm : Form
{
    internal static readonly Color Green = Color.FromArgb(49, 93, 73);
    internal static readonly Color Ink = Color.FromArgb(38, 53, 45);
    internal static readonly Color Muted = Color.FromArgb(99, 115, 106);
    internal static readonly Color Paper = Color.FromArgb(247, 248, 247);
    internal static readonly Color Line = Color.FromArgb(223, 229, 224);
    private readonly string appRoot = AppDomain.CurrentDomain.BaseDirectory;
    private readonly string settingsRoot = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "DrillOps", "CAD QAQC");
    private readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = 16 * 1024 * 1024 };
    private readonly TextBox sourceBox = new TextBox(), outputBox = new TextBox(), cadBox = new TextBox();
    private readonly ComboBox siteBox = new ComboBox();
    private readonly Dictionary<string, string> sourceRoots = new Dictionary<string, string>();
    private readonly Dictionary<string, string> outputRoots = new Dictionary<string, string>();
    private string currentProfile = "ironbark";
    private bool loadingSettings;
    private readonly Button runButton = new Button(), reportButton = new Button(), browserButton = new Button();
    private readonly CheckBox syncCheck = new CheckBox();
    private readonly Label statusLabel = new Label(), syncLabel = new Label(), countLabel = new Label(), historyLabel = new Label();
    private readonly ProgressBar progress = new ProgressBar();
    private readonly DataGridView findings = new DataGridView();
    private readonly ListBox history = new ListBox();
    private readonly MetricCard collar = new MetricCard("Collar checks"), gas = new MetricCard("Gas checks"), tails = new MetricCard("Coal seam / tails");
    private readonly ChecklistState checklistState = new ChecklistState();
    private readonly CoveragePanel coverage = new CoveragePanel();
    private readonly TabControl tabs = new TabControl();
    private CollarCorrectionsPanel corrections;
    private readonly System.Windows.Forms.Timer pollTimer = new System.Windows.Forms.Timer();
    private readonly List<Control> pathControls = new List<Control>();
    private Process bridge;
    private OwnedProcessJob bridgeJob;
    private HttpClient client;
    private Task stdoutDrain;
    private string bridgeConfig = "", sessionKey = "", currentReport = "", lastRenderedRun = "", lastHistory = "", currentState = "idle";
    private int port;
    private bool busy, polling, closing;

    public CheckerForm()
    {
        Text = "DrillOps | CAD QAQC";
        StartPosition = FormStartPosition.CenterScreen;
        Size = new Size(1180, 897);
        MinimumSize = new Size(1000, 777);
        AutoScaleMode = AutoScaleMode.Dpi;
        Font = new Font("Segoe UI", 9F);
        BackColor = Paper;
        ForeColor = Ink;
        BuildLayout();
        LoadSettings();
        checklistState.Reset(currentProfile); coverage.SetState(checklistState); ResetTailMetric();
        siteBox.SelectedIndexChanged += async delegate { await ChangeSiteAsync(); };
        pollTimer.Interval = 1000;
        pollTimer.Tick += async delegate { await PollAsync(); };
        runButton.Click += async delegate { await RunAsync(); };
        reportButton.Click += delegate { OpenReport(); };
        browserButton.Click += delegate { OpenDrillOps(client != null); };
        history.SelectedIndexChanged += delegate { ShowSelectedHistory(); };
        sourceBox.TextChanged += delegate { if (!loadingSettings) corrections.ClearAudit("Source folder changed. Run QAQC before fixing collars."); };
        FormClosing += ClosingForm;
        Shown += async delegate { await ConnectAsync(); };
    }

    private Label LabelFor(string text, float size, bool bold)
    {
        return new Label { Text = text, AutoSize = true, Font = new Font("Segoe UI", size, bold ? FontStyle.Bold : FontStyle.Regular), ForeColor = Ink, Margin = new Padding(0) };
    }

    private void StyleButton(Button button, string caption, bool primary)
    {
        button.Text = caption; button.UseMnemonic = false; button.AutoSize = true; button.Height = 34; button.Padding = new Padding(13, 4, 13, 4);
        button.FlatStyle = FlatStyle.Flat; button.FlatAppearance.BorderColor = primary ? Green : Line;
        button.BackColor = primary ? Green : Color.White; button.ForeColor = primary ? Color.White : Ink;
        button.Font = new Font("Segoe UI", 9F, FontStyle.Bold); button.Cursor = Cursors.Hand;
        button.Margin = new Padding(0, 0, 8, 0); button.UseVisualStyleBackColor = false;
    }

    private void BuildLayout()
    {
        tabs.Dock = DockStyle.Fill;
        var auditTab = new TabPage("Audit") { BackColor = Paper };
        var correctionTab = new TabPage("Fix collars") { BackColor = Paper };
        corrections = new CollarCorrectionsPanel(RunCorrectionCommandAsync, RerunAfterCorrectionAsync, settingsRoot);
        corrections.Dock = DockStyle.Fill; correctionTab.Controls.Add(corrections);
        tabs.TabPages.Add(auditTab); tabs.TabPages.Add(correctionTab); Controls.Add(tabs);
        corrections.BusyChanged += delegate { bool enabled = !corrections.Busy && !busy && currentState != "running"; runButton.Enabled = enabled; history.Enabled = enabled; syncCheck.Enabled = enabled; foreach (Control control in pathControls) control.Enabled = enabled; };
        var outer = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 1, RowCount = 9, Padding = new Padding(22, 16, 22, 10) };
        outer.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
        foreach (float height in new float[] { 72, 164, 47, 57, 130 }) outer.RowStyles.Add(new RowStyle(SizeType.Absolute, height));
        outer.RowStyles.Add(new RowStyle(SizeType.Absolute, 59));
        outer.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        outer.RowStyles.Add(new RowStyle(SizeType.Absolute, 31));
        outer.RowStyles.Add(new RowStyle(SizeType.Absolute, 20));
        auditTab.Controls.Add(outer);

        var header = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 2, RowCount = 2, Margin = new Padding(0) };
        header.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100)); header.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 200));
        header.RowStyles.Add(new RowStyle(SizeType.Absolute, 36)); header.RowStyles.Add(new RowStyle(SizeType.Absolute, 26));
        header.Controls.Add(LabelFor("DrillOps  /  CAD QAQC", 21F, true), 0, 0);
        var subtitle = LabelFor("Ironbark and Carborough Downs · collar, gas and coal seam CAD checks", 10F, false); subtitle.ForeColor = Muted;
        header.Controls.Add(subtitle, 0, 1);
        var badge = LabelFor("DATA  •  LOCAL CHECKER", 9F, true); badge.ForeColor = Green; badge.Anchor = AnchorStyles.Right; header.Controls.Add(badge, 1, 0);
        outer.Controls.Add(header, 0, 0);

        var paths = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 3, RowCount = 4, Margin = new Padding(0, 0, 0, 12) };
        paths.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 116)); paths.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100)); paths.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 94));
        paths.RowStyles.Add(new RowStyle(SizeType.Absolute, 37));
        var siteCaption = LabelFor("Audit site", 9F, false); siteCaption.Anchor = AnchorStyles.Left; paths.Controls.Add(siteCaption, 0, 0);
        siteBox.DropDownStyle = ComboBoxStyle.DropDownList; siteBox.Items.AddRange(new object[] { "Ironbark", "Carborough Downs" }); siteBox.Width = 265; siteBox.Margin = new Padding(0, 4, 9, 4); paths.Controls.Add(siteBox, 1, 0); pathControls.Add(siteBox);
        AddPathRow(paths, 1, "Source folder", sourceBox, false);
        AddPathRow(paths, 2, "Save reports to", outputBox, false);
        AddPathRow(paths, 3, "AutoCAD console", cadBox, true);
        outer.Controls.Add(paths, 0, 1);

        var actions = new FlowLayoutPanel { Dock = DockStyle.Fill, Margin = new Padding(0), WrapContents = false };
        StyleButton(runButton, "Run & sync", true); StyleButton(reportButton, "Open report", false); reportButton.Enabled = false;
        StyleButton(browserButton, "Open DrillOps", false);
        syncCheck.Text = "Sync results to DrillOps"; syncCheck.Checked = true; syncCheck.AutoSize = true; syncCheck.Margin = new Padding(8, 9, 0, 0);
        syncCheck.CheckedChanged += delegate { runButton.Text = syncCheck.Checked ? "Run & sync" : "Run checks"; };
        actions.Controls.AddRange(new Control[] { runButton, reportButton, browserButton, syncCheck }); outer.Controls.Add(actions, 0, 2);

        var progressArea = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 1, RowCount = 2, Margin = new Padding(0, 1, 0, 10) };
        progressArea.RowStyles.Add(new RowStyle(SizeType.Absolute, 25)); progressArea.RowStyles.Add(new RowStyle(SizeType.Absolute, 9));
        statusLabel.Text = "Ready to check the latest drawings and registers."; statusLabel.AutoEllipsis = true; statusLabel.Dock = DockStyle.Fill;
        progress.Dock = DockStyle.Fill; progress.Minimum = 0; progress.Maximum = 100; progress.Margin = new Padding(0);
        progressArea.Controls.Add(statusLabel, 0, 0); progressArea.Controls.Add(progress, 0, 1); outer.Controls.Add(progressArea, 0, 3);

        var metrics = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 3, RowCount = 1, Margin = new Padding(0, 0, 0, 12) };
        for (int column = 0; column < 3; column++) metrics.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100F / 3));
        collar.Dock = DockStyle.Fill; collar.Margin = new Padding(0, 0, 6, 0); gas.Dock = DockStyle.Fill; gas.Margin = new Padding(6, 0, 6, 0); tails.Dock = DockStyle.Fill; tails.Margin = new Padding(6, 0, 0, 0);
        metrics.Controls.Add(collar, 0, 0); metrics.Controls.Add(gas, 1, 0); metrics.Controls.Add(tails, 2, 0); outer.Controls.Add(metrics, 0, 4);

        coverage.Dock = DockStyle.Fill; coverage.Margin = new Padding(0, 0, 0, 9);
        Action sizeCoverage = delegate { outer.RowStyles[5].Height = coverage.Expanded ? Math.Min(195, Math.Max(120, outer.ClientSize.Height - 647)) : 59; };
        coverage.ExpandedChanged += delegate { sizeCoverage(); };
        outer.ClientSizeChanged += delegate { sizeCoverage(); };
        outer.Controls.Add(coverage, 0, 5);

        var body = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 2, RowCount = 2, Margin = new Padding(0) };
        body.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100)); body.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 218));
        body.RowStyles.Add(new RowStyle(SizeType.Absolute, 29)); body.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        countLabel.Text = "Findings"; countLabel.Font = new Font(Font, FontStyle.Bold); countLabel.Dock = DockStyle.Fill;
        historyLabel.Text = "Recent runs"; historyLabel.Font = new Font(Font, FontStyle.Bold); historyLabel.Dock = DockStyle.Fill; historyLabel.Margin = new Padding(14, 0, 0, 0);
        body.Controls.Add(countLabel, 0, 0); body.Controls.Add(historyLabel, 1, 0);
        findings.Dock = DockStyle.Fill; findings.ReadOnly = true; findings.AllowUserToAddRows = false; findings.AllowUserToDeleteRows = false; findings.AllowUserToResizeRows = false;
        findings.RowHeadersVisible = false; findings.BackgroundColor = Color.White; findings.BorderStyle = BorderStyle.None; findings.CellBorderStyle = DataGridViewCellBorderStyle.SingleHorizontal;
        findings.GridColor = Line; findings.SelectionMode = DataGridViewSelectionMode.FullRowSelect; findings.MultiSelect = false; findings.AutoSizeColumnsMode = DataGridViewAutoSizeColumnsMode.Fill;
        findings.EnableHeadersVisualStyles = false; findings.ColumnHeadersDefaultCellStyle.BackColor = Color.FromArgb(237, 243, 238); findings.ColumnHeadersDefaultCellStyle.ForeColor = Green;
        findings.ColumnHeadersDefaultCellStyle.Font = new Font(Font, FontStyle.Bold); findings.ColumnHeadersHeight = 31; findings.RowTemplate.Height = 27;
        findings.DefaultCellStyle.SelectionBackColor = Color.FromArgb(225, 236, 228); findings.DefaultCellStyle.SelectionForeColor = Ink;
        findings.DefaultCellStyle.Padding = new Padding(5, 0, 3, 0); findings.DefaultCellStyle.ForeColor = Ink;
        findings.Columns.Add("hole", "Borehole"); findings.Columns.Add("check", "Check"); findings.Columns.Add("status", "Result"); findings.Columns.Add("detail", "Finding");
        findings.Columns[0].FillWeight = 18; findings.Columns[1].FillWeight = 15; findings.Columns[2].FillWeight = 14; findings.Columns[3].FillWeight = 53;
        findings.Columns[3].DefaultCellStyle.WrapMode = DataGridViewTriState.False;
        findings.CellToolTipTextNeeded += delegate(object sender, DataGridViewCellToolTipTextNeededEventArgs e) { if (e.RowIndex >= 0 && e.ColumnIndex >= 0) e.ToolTipText = Convert.ToString(findings.Rows[e.RowIndex].Cells[e.ColumnIndex].Value); };
        findings.Margin = new Padding(0); body.Controls.Add(findings, 0, 1);
        history.Dock = DockStyle.Fill; history.BorderStyle = BorderStyle.FixedSingle; history.BackColor = Color.White; history.ForeColor = Ink; history.DrawMode = DrawMode.OwnerDrawFixed; history.ItemHeight = 44; history.IntegralHeight = false;
        history.DrawItem += delegate(object sender, DrawItemEventArgs e)
        {
            if (e.Index < 0 || e.Index >= history.Items.Count) return;
            var item = history.Items[e.Index] as RunItem; if (item == null) return;
            bool selected = (e.State & DrawItemState.Selected) != 0;
            using (var background = new SolidBrush(selected ? Color.FromArgb(225, 236, 228) : Color.White)) e.Graphics.FillRectangle(background, e.Bounds);
            using (var titleFont = new Font(Font, FontStyle.Bold)) TextRenderer.DrawText(e.Graphics, item.SiteName, titleFont, new Rectangle(e.Bounds.X + 8, e.Bounds.Y + 4, e.Bounds.Width - 16, 18), Ink, TextFormatFlags.EndEllipsis);
            TextRenderer.DrawText(e.Graphics, item.DateLabel, Font, new Rectangle(e.Bounds.X + 8, e.Bounds.Y + 23, e.Bounds.Width - 16, 18), Muted, TextFormatFlags.EndEllipsis);
            e.DrawFocusRectangle();
        };
        history.Margin = new Padding(14, 0, 0, 0); body.Controls.Add(history, 1, 1); outer.Controls.Add(body, 0, 6);
        syncLabel.Text = "Sync uses your signed-in DrillOps browser."; syncLabel.ForeColor = Muted; syncLabel.Dock = DockStyle.Fill; syncLabel.Padding = new Padding(0, 8, 0, 0); syncLabel.AutoEllipsis = true; outer.Controls.Add(syncLabel, 0, 7);
        var footer = LabelFor("Audit leaves source files unchanged", 8F, false); footer.ForeColor = Muted; outer.Controls.Add(footer, 0, 8);
    }

    private void AddPathRow(TableLayoutPanel panel, int row, string label, TextBox field, bool file)
    {
        panel.RowStyles.Add(new RowStyle(SizeType.Absolute, 37));
        var caption = LabelFor(label, 9F, false); caption.Anchor = AnchorStyles.Left; panel.Controls.Add(caption, 0, row);
        field.Dock = DockStyle.Fill; field.Margin = new Padding(0, 5, 9, 4); field.BorderStyle = BorderStyle.FixedSingle; panel.Controls.Add(field, 1, row);
        var browse = new Button(); StyleButton(browse, "Browse…", false); browse.Padding = new Padding(5, 0, 5, 0); browse.Dock = DockStyle.Fill; browse.Margin = new Padding(0, 2, 0, 4);
        browse.Click += delegate
        {
            if (file) { using (var dialog = new OpenFileDialog { Title = "Select AutoCAD Core Console", Filter = "AutoCAD Core Console (accoreconsole.exe)|accoreconsole.exe", FileName = field.Text, CheckFileExists = true }) { if (dialog.ShowDialog(this) == DialogResult.OK) field.Text = dialog.FileName; } }
            else { using (var dialog = new FolderBrowserDialog { Description = label, SelectedPath = Directory.Exists(field.Text) ? field.Text : "", ShowNewFolderButton = label == "Save reports to" }) { if (dialog.ShowDialog(this) == DialogResult.OK) field.Text = dialog.SelectedPath; } }
        };
        panel.Controls.Add(browse, 2, row); pathControls.Add(field); pathControls.Add(browse);
    }

    private void LoadSettings()
    {
        loadingSettings = true;
        sourceRoots["ironbark"] = DefaultSource("ironbark"); sourceRoots["carborough"] = DefaultSource("carborough");
        outputRoots["ironbark"] = @"H:\7. Tech Services\12. Exploration\Borehole Tools\Borehole QAQC"; outputRoots["carborough"] = Path.Combine(settingsRoot, "exports", "Carborough Downs");
        sourceBox.Text = sourceRoots["ironbark"];
        outputBox.Text = outputRoots["ironbark"];
        cadBox.Text = FindAutoCad();
        try
        {
            string sourceFile = Path.Combine(settingsRoot, "site-sources.json");
            if (File.Exists(sourceFile)) { var savedSources = Parse(File.ReadAllText(sourceFile)); foreach (string profile in new string[] { "ironbark", "carborough" }) if (TextOf(savedSources, profile) != "") sourceRoots[profile] = TextOf(savedSources, profile); }
            string outputFile = Path.Combine(settingsRoot, "site-outputs.json");
            if (File.Exists(outputFile)) { var savedOutputs = Parse(File.ReadAllText(outputFile)); foreach (string profile in new string[] { "ironbark", "carborough" }) if (TextOf(savedOutputs, profile) != "") outputRoots[profile] = TextOf(savedOutputs, profile); }
            string file = Path.Combine(settingsRoot, "settings.json");
            if (File.Exists(file))
            {
                var saved = Parse(File.ReadAllText(file));
                currentProfile = TextOf(saved, "profile") == "carborough" ? "carborough" : "ironbark";
                if (TextOf(saved, "sourceRoot") != "") sourceRoots[currentProfile] = TextOf(saved, "sourceRoot");
                if (TextOf(saved, "outputRoot") != "") outputRoots[currentProfile] = TextOf(saved, "outputRoot");
                if (TextOf(saved, "autoCadPath") != "") cadBox.Text = TextOf(saved, "autoCadPath");
            }
        }
        catch { statusLabel.Text = "Saved paths could not be read. Select the folders for this computer."; }
        finally { sourceBox.Text = sourceRoots[currentProfile]; outputBox.Text = outputRoots[currentProfile]; siteBox.SelectedIndex = currentProfile == "carborough" ? 1 : 0; loadingSettings = false; }
    }

    private static string DefaultSource(string profile) { return profile == "carborough" ? @"G:\16. Technical Services" : @"H:\7. Tech Services"; }
    private static string SharedSource(string profile) { return profile == "carborough" ? @"\\fitzroyoz.com\global\Carborough Downs (G)\16. Technical Services" : @"\\IB-FILE-01\Ironbark_No1\7. Tech Services"; }

    private async Task ChangeSiteAsync()
    {
        if (loadingSettings || busy || corrections.Busy || currentState == "running") return;
        corrections.ClearAudit("Choose a completed audit for this site.");
        sourceRoots[currentProfile] = sourceBox.Text.Trim();
        outputRoots[currentProfile] = outputBox.Text.Trim();
        currentProfile = siteBox.SelectedIndex == 1 ? "carborough" : "ironbark";
        sourceBox.Text = sourceRoots[currentProfile];
        outputBox.Text = outputRoots[currentProfile];
        StopBridge(); currentState = "idle"; currentReport = ""; lastRenderedRun = ""; lastHistory = "";
        reportButton.Enabled = false; findings.Rows.Clear(); countLabel.Text = "Findings"; history.Items.Clear();
        collar.SetCounts(new Dictionary<string, object>()); gas.SetCounts(new Dictionary<string, object>()); ResetTailMetric();
        checklistState.Reset(currentProfile); coverage.SetState(checklistState);
        await ConnectAsync();
    }

    private static string FindAutoCad()
    {
        string preferred = @"C:\Program Files\Autodesk\AutoCAD LT 2026\accoreconsole.exe";
        if (File.Exists(preferred)) return preferred;
        try
        {
            string root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Autodesk");
            string[] dirs = Directory.GetDirectories(root, "AutoCAD*"); Array.Sort(dirs, StringComparer.OrdinalIgnoreCase); Array.Reverse(dirs);
            foreach (string dir in dirs) { string candidate = Path.Combine(dir, "accoreconsole.exe"); if (File.Exists(candidate)) return candidate; }
        }
        catch { }
        return preferred;
    }

    private string ConfigJson()
    {
        return json.Serialize(new Dictionary<string, object> { { "profile", currentProfile }, { "sourceRoot", sourceBox.Text.Trim() }, { "outputRoot", outputBox.Text.Trim() }, { "autoCadPath", cadBox.Text.Trim() } });
    }

    private void SaveSettings(string config)
    {
        Directory.CreateDirectory(settingsRoot);
        sourceRoots[currentProfile] = sourceBox.Text.Trim();
        outputRoots[currentProfile] = outputBox.Text.Trim();
        File.WriteAllText(Path.Combine(settingsRoot, "site-sources.json"), json.Serialize(sourceRoots), new UTF8Encoding(false));
        File.WriteAllText(Path.Combine(settingsRoot, "site-outputs.json"), json.Serialize(outputRoots), new UTF8Encoding(false));
        File.WriteAllText(Path.Combine(settingsRoot, "settings.json"), config, new UTF8Encoding(false));
    }

    private async Task ConnectAsync()
    {
        if (busy || closing) return;
        busy = true; runButton.Enabled = false;
        foreach (Control control in pathControls) control.Enabled = false;
        try { await EnsureBridgeAsync(); await PollAsync(); }
        catch (Exception error) { ShowError("Checker could not connect", error); }
        finally { busy = false; if (!closing) { runButton.Enabled = currentState != "running"; foreach (Control control in pathControls) control.Enabled = currentState != "running"; } }
    }

    private async Task<bool> RunAsync()
    {
        if (busy || corrections.Busy || currentState == "running" || closing) return false;
        corrections.ClearAudit("QAQC is running. Collar changes require its completed audit.");
        bool started = false;
        checklistState.BeginRun(currentProfile); coverage.SetState(checklistState);
        history.ClearSelected();
        busy = true; runButton.Enabled = false;
        foreach (Control control in pathControls) control.Enabled = false;
        try
        {
            string source = sourceBox.Text.Trim(), output = outputBox.Text.Trim(), acad = cadBox.Text.Trim();
            bool sourceAvailable = await Task.Run(() => Directory.Exists(source));
            if (!sourceAvailable && String.Equals(source.TrimEnd('\\', '/'), DefaultSource(currentProfile), StringComparison.OrdinalIgnoreCase))
            {
                string sharedSource = SharedSource(currentProfile);
                sourceAvailable = await Task.Run(() => Directory.Exists(sharedSource));
                if (sourceAvailable) { source = sharedSource; sourceBox.Text = sharedSource; }
            }
            if (!sourceAvailable) throw new IOException("The source folder is unavailable. Connect the network drive or select its shared folder.");
            if (String.IsNullOrWhiteSpace(output) || !Path.IsPathRooted(output)) throw new IOException("Select a full folder path for reports.");
            if (!File.Exists(acad) || !String.Equals(Path.GetFileName(acad), "accoreconsole.exe", StringComparison.OrdinalIgnoreCase)) throw new IOException("Select accoreconsole.exe from your installed AutoCAD folder.");
            await Task.Run(() => Directory.CreateDirectory(output));
            await EnsureBridgeAsync();
            using (var response = await client.PostAsync("/run", new StringContent("{}", Encoding.UTF8, "application/json")))
            {
                if (!response.IsSuccessStatusCode) throw new IOException(await ResponseError(response));
            }
            currentState = "running"; lastRenderedRun = ""; currentReport = ""; reportButton.Enabled = false;
            started = true;
            corrections.AuditStatus("running", "Fresh QAQC has started.");
            checklistState.ApplyStatus("running", false, currentProfile, 0, 0); coverage.SetState(checklistState);
            collar.SetCounts(new Dictionary<string, object>()); gas.SetCounts(new Dictionary<string, object>()); ResetTailMetric();
            findings.Rows.Clear(); countLabel.Text = "Findings · checking…"; history.Enabled = false;
            syncLabel.Text = syncCheck.Checked ? "Waiting for DrillOps to import this run…" : "Local run. Open DrillOps when you are ready to sync.";
            if (syncCheck.Checked) OpenDrillOps(true);
            await PollAsync();
        }
        catch (Exception error) { checklistState.Failed(currentProfile); coverage.SetState(checklistState); ShowError("Checks could not start", error); }
        finally
        {
            busy = false;
            if (!closing) { runButton.Enabled = currentState != "running"; foreach (Control control in pathControls) control.Enabled = currentState != "running"; }
        }
        return started;
    }

    private async Task<bool> RerunAfterCorrectionAsync()
    {
        // The correction receipt has already been retained before this callback.
        // A failed rerun does not undo or conceal verified source-file writes.
        return await RunAsync();
    }

    private async Task<Dictionary<string, object>> RunCorrectionCommandAsync(Dictionary<string, object> request)
    {
        if (closing || currentState == "running") throw new IOException("Wait for the current audit to finish.");
        if (TextOf(request,"profile") != currentProfile) throw new IOException("Select this audit's site before reviewing collar changes.");
        string folder = Path.Combine(settingsRoot,"correction-requests",Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(folder);
        string configPath = Path.Combine(folder,"settings.json"), requestPath = Path.Combine(folder,"request.json");
        File.WriteAllText(configPath,ConfigJson(),new UTF8Encoding(false));
        File.WriteAllText(requestPath,json.Serialize(request),new UTF8Encoding(false));
        await Task.Run((Action)EnsureRuntime);
        string script = Path.Combine(appRoot,"correction-cli.mjs");
        if (!File.Exists(script)) throw new IOException("The collar-correction files are missing. Extract the full portable package.");
        var info = new ProcessStartInfo(Path.Combine(appRoot,"runtime","node.exe"),Quote(script)+" --config "+Quote(configPath)+" --request "+Quote(requestPath))
        { WorkingDirectory=appRoot,UseShellExecute=false,CreateNoWindow=true,WindowStyle=ProcessWindowStyle.Hidden,RedirectStandardOutput=true,RedirectStandardError=true };
        using (var process = new Process { StartInfo=info })
        {
            if (!process.Start()) throw new IOException("The collar-correction worker could not start.");
            using (var owned = new OwnedProcessJob(process))
            {
                Task<string> stdout=process.StandardOutput.ReadToEndAsync(), stderr=process.StandardError.ReadToEndAsync();
                Task exit=Task.Run((Action)process.WaitForExit);
                if (await Task.WhenAny(exit,Task.Delay(TimeSpan.FromMinutes(15)))!=exit)
                    throw new IOException("The collar-correction worker timed out. Review the correction history before retrying any file changes.");
                string text=await stdout, error=await stderr;
                var result=Parse(text);
                if (process.ExitCode!=0 && result.Count==0)
                    throw new IOException(error.Trim()!="" ? error.Trim() : "The correction worker stopped without a verified result. Review correction history before retrying.");
                if (result.Count==0) throw new IOException("The correction worker returned no result. Review the correction history before retrying.");
                return result;
            }
        }
    }

    private async Task EnsureBridgeAsync()
    {
        string config = ConfigJson();
        if (bridge != null && !bridge.HasExited && client != null && config == bridgeConfig) { pollTimer.Start(); return; }
        StopBridge();
        SaveSettings(config);
        statusLabel.Text = "Starting the local checker…";
        await Task.Run((Action)EnsureRuntime);
        string script = Path.Combine(appRoot, "bridge.mjs");
        if (!File.Exists(script)) throw new FileNotFoundException("The checker files are incomplete. Extract the complete portable ZIP before opening the EXE.");
        var info = new ProcessStartInfo(Path.Combine(appRoot, "runtime", "node.exe"), Quote(script) + " --config " + Quote(Path.Combine(settingsRoot, "settings.json")))
        {
            WorkingDirectory = appRoot, UseShellExecute = false, CreateNoWindow = true, WindowStyle = ProcessWindowStyle.Hidden, RedirectStandardOutput = true, RedirectStandardError = true
        };
        bridge = new Process { StartInfo = info };
        // Drain stderr without recording session secrets or opening a console window.
        bridge.ErrorDataReceived += delegate { };
        if (!bridge.Start()) throw new IOException("The local checker process could not start.");
        bridgeJob = new OwnedProcessJob(bridge);
        bridge.BeginErrorReadLine();
        Task<string> firstLine = bridge.StandardOutput.ReadLineAsync();
        if (await Task.WhenAny(firstLine, Task.Delay(20000)) != firstLine) { StopBridge(); throw new IOException("The local checker did not respond. Check that the portable package is complete."); }
        string line = await firstLine;
        var hello = Parse(line ?? "{}");
        port = NumberOf(hello, "port"); sessionKey = TextOf(hello, "key");
        if (port < 1024 || port > 65535 || sessionKey.Length < 32) { StopBridge(); throw new IOException("The local checker returned an invalid connection."); }
        // Remaining output is drained without logging it.
        var stdout = bridge.StandardOutput; stdoutDrain = Task.Run(async delegate { try { while (await stdout.ReadLineAsync() != null) { } } catch { } });
        client = new HttpClient(new HttpClientHandler { UseProxy = false }) { BaseAddress = new Uri("http://127.0.0.1:" + port), Timeout = TimeSpan.FromSeconds(10) };
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", sessionKey);
        bridgeConfig = config; pollTimer.Start();
    }

    private void EnsureRuntime()
    {
        string node = Path.Combine(appRoot, "runtime", "node.exe"), excel = Path.Combine(appRoot, "runtime", "exceljs.cjs");
        if (File.Exists(node) && File.Exists(excel)) return;
        string archive = Path.Combine(appRoot, "runtime-win-x64.zip");
        if (!File.Exists(archive)) throw new IOException("The portable runtime is missing. Extract all files from the DrillOps CAD QAQC ZIP.");
        string root = Path.GetFullPath(appRoot).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
        using (var zip = ZipFile.OpenRead(archive))
        {
            // Validate the complete archive before writing any entry.
            foreach (var entry in zip.Entries)
            {
                string name = entry.FullName.Replace('/', Path.DirectorySeparatorChar);
                string destination = Path.GetFullPath(Path.Combine(root, name));
                if (Path.IsPathRooted(name) || !name.StartsWith("runtime" + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase) || !destination.StartsWith(root + "runtime" + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)) throw new IOException("The runtime archive contains an invalid file path.");
                if (name.IndexOf(':') >= 0 || entry.Length > 200L * 1024 * 1024) throw new IOException("The runtime archive is invalid.");
            }
            foreach (var entry in zip.Entries)
            {
                string destination = Path.GetFullPath(Path.Combine(root, entry.FullName.Replace('/', Path.DirectorySeparatorChar)));
                if (entry.FullName.EndsWith("/")) { Directory.CreateDirectory(destination); continue; }
                string parent = Path.GetDirectoryName(destination);
                for (string ancestor = parent; ancestor != null && ancestor.StartsWith(root, StringComparison.OrdinalIgnoreCase); ancestor = Path.GetDirectoryName(ancestor))
                    if (Directory.Exists(ancestor) && (File.GetAttributes(ancestor) & FileAttributes.ReparsePoint) != 0) throw new IOException("Runtime extraction cannot use a redirected folder.");
                Directory.CreateDirectory(parent);
                if (File.Exists(destination) && (File.GetAttributes(destination) & FileAttributes.ReparsePoint) != 0) throw new IOException("Runtime extraction cannot replace a redirected file.");
                entry.ExtractToFile(destination, true);
            }
        }
        if (!File.Exists(node) || !File.Exists(excel)) throw new IOException("The portable runtime is incomplete.");
    }

    private async Task PollAsync()
    {
        if (polling || closing || client == null) return;
        polling = true;
        HttpClient requestClient = client;
        try
        {
            using (var response = await requestClient.GetAsync("/status"))
            {
                if (!Object.ReferenceEquals(client, requestClient)) return;
                if ((int)response.StatusCode == 410)
                {
                    StopBridge(); currentState = "failed"; statusLabel.Text = "This local session expired. Run again to reconnect."; syncLabel.Text = "Sync is not confirmed."; corrections.AuditStatus("failed",statusLabel.Text);
                    checklistState.Disconnected(); coverage.SetState(checklistState);
                    runButton.Enabled = !busy && !corrections.Busy; foreach (Control control in pathControls) control.Enabled = !busy && !corrections.Busy; return;
                }
                if (!response.IsSuccessStatusCode) throw new IOException(await ResponseError(response));
                var status = Parse(await response.Content.ReadAsStringAsync());
                if (!closing && Object.ReferenceEquals(client, requestClient)) RenderStatus(status);
            }
        }
        catch (Exception error)
        {
            if (!closing && Object.ReferenceEquals(client, requestClient)) { pollTimer.Stop(); currentState = "failed"; statusLabel.Text = "Connection ended. Run again to reconnect. " + error.Message; syncLabel.Text = "Sync is not confirmed."; checklistState.Disconnected(); coverage.SetState(checklistState); corrections.AuditStatus("failed",statusLabel.Text); runButton.Enabled = !busy && !corrections.Busy; foreach (Control control in pathControls) control.Enabled = !busy && !corrections.Busy; }
        }
        finally { polling = false; }
    }

    private void RenderStatus(Dictionary<string, object> status)
    {
        currentState = TextOf(status, "state");
        string message = TextOf(status, "message"); statusLabel.Text = message == "" ? "Ready to check the latest drawings and registers." : message;
        int percent = Math.Max(0, Math.Min(100, NumberOf(status, "progress"))); progress.Value = percent;
        bool running = currentState == "running";
        history.Enabled = !running && !corrections.Busy;
        runButton.Enabled = !running && !busy && !corrections.Busy; foreach (Control control in pathControls) control.Enabled = !running && !busy && !corrections.Busy;
        syncCheck.Enabled = !running && !corrections.Busy;
        corrections.AuditStatus(currentState,message);
        var summary = ObjectOf(status, "summary");
        string runId = TextOf(status, "run_id");
        bool verifiedCompleted = ChecklistState.IsVerifiedCompletion(status);
        checklistState.ApplyStatus(currentState, verifiedCompleted, ProfileOf(summary, currentProfile), NumberOf(ObjectOf(summary, "collar"), "total"), NumberOf(ObjectOf(summary, "gas"), "total"), ObjectOf(summary, "tails"));
        coverage.SetState(checklistState);
        if (verifiedCompleted && !checklistState.HistorySelected && !checklistState.WaitingForNewRun && (runId != lastRenderedRun || lastRenderedRun == "")) { RenderSummary(summary); lastRenderedRun = runId; }
        var sync = ObjectOf(status, "sync");
        if (TextOf(sync, "message") != "") syncLabel.Text = TextOf(sync, "message");
        else if (currentState == "complete" && syncCheck.Checked) syncLabel.Text = "Checks complete. Keep DrillOps open to finish importing the results.";
        else if (currentState == "complete") syncLabel.Text = "Checks complete. The local report is ready.";
        else if (currentState == "failed") syncLabel.Text = "This run has not been synced.";
        object rawHistory;
        if (status.TryGetValue("history", out rawHistory))
        {
            string marker = json.Serialize(rawHistory);
            if (marker != lastHistory)
            {
                lastHistory = marker; history.Items.Clear();
                foreach (var item in AsObjects(rawHistory)) history.Items.Add(new RunItem(item));
                historyLabel.Text = "Recent runs (" + history.Items.Count + ")";
            }
        }
    }

    private void RenderSummary(Dictionary<string, object> summary)
    {
        collar.SetCounts(ObjectOf(summary, "collar")); gas.SetCounts(ObjectOf(summary, "gas"));
        var tailSummary = new TailCheckSummary(ObjectOf(summary, "tails"));
        if (tailSummary.Present && tailSummary.Supported) tails.SetCounts(ObjectOf(summary, "tails"));
        else tails.SetUnavailable(tailSummary.Present ? "Not configured" : "Not checked", tailSummary.Present ? "No site tail source configured." : "Run again to check coal seam tails.");
        currentReport = TextOf(summary, "report_path"); reportButton.Enabled = currentReport != "" && File.Exists(currentReport);
        string auditProfile=ProfileOf(summary,currentProfile), runPath=TextOf(summary,"run_path");
        if (runPath=="" && currentReport!="") runPath=Path.GetDirectoryName(currentReport);
        if (checklistState.Verified && auditProfile==currentProfile) corrections.BindAudit(runPath,currentProfile,TextOf(summary,"generated_at"));
        else corrections.ClearAudit(auditProfile!=currentProfile ? "Select this audit's site on the Audit tab before fixing collars." : "Choose a verified completed audit.");
        findings.Rows.Clear(); object rows;
        if (summary.TryGetValue("findings", out rows))
        {
            foreach (var row in AsObjects(rows))
            {
                int index = findings.Rows.Add(TextOf(row, "hole"), TextOf(row, "check"), TextOf(row, "status"), TextOf(row, "detail"));
                string result = TextOf(row, "status").ToLowerInvariant();
                findings.Rows[index].Cells[2].Style.ForeColor = result.Contains("pass") ? Green : result.Contains("review") ? Color.FromArgb(139, 105, 42) : Color.FromArgb(162, 69, 51);
            }
        }
        countLabel.Text = "Findings (" + findings.Rows.Count + ")";
    }

    private void ShowSelectedHistory()
    {
        var item = history.SelectedItem as RunItem;
        if (item == null || currentState == "running" || corrections.Busy) return;
        var summary = ObjectOf(item.Data, "summary");
        checklistState.SelectHistory(TextOf(item.Data, "run_id") != "" && summary.Count > 0, ProfileOf(item.Data, ProfileOf(summary, currentProfile)), NumberOf(ObjectOf(summary, "collar"), "total"), NumberOf(ObjectOf(summary, "gas"), "total"), ObjectOf(summary, "tails"));
        coverage.SetState(checklistState);
        if (summary.Count > 0) RenderSummary(summary);
        string report = TextOf(item.Data, "report_path"); if (report != "") currentReport = report;
        reportButton.Enabled = currentReport != "" && File.Exists(currentReport);
        countLabel.Text = "Findings · " + item.ToString();
    }

    private void OpenReport()
    {
        try { if (File.Exists(currentReport)) Process.Start(new ProcessStartInfo(currentReport) { UseShellExecute = true }); else throw new IOException("The report is no longer in its saved folder."); }
        catch (Exception error) { ShowError("Report could not open", error); }
    }

    private void ResetTailMetric()
    {
        tails.SetUnavailable(currentProfile == "carborough" ? "Not configured" : "Not checked", currentProfile == "carborough" ? "No site tail source configured." : "Run checks to compare coal seam tails.");
    }

    private void OpenDrillOps(bool handoff)
    {
        string address = "https://www.drillops.com.au/data.html?view=data-imports";
        if (handoff && port > 0 && sessionKey != "") address += "#cad-runner=" + port + "&cad-key=" + Uri.EscapeDataString(sessionKey);
        try { Process.Start(new ProcessStartInfo(address) { UseShellExecute = true }); }
        catch { syncLabel.Text = "The browser could not open. Open DrillOps, then use Open DrillOps here to connect this run."; }
    }

    private void ShowError(string title, Exception error)
    {
        statusLabel.Text = error.Message; progress.Value = 0;
        MessageBox.Show(this, error.Message, title, MessageBoxButtons.OK, MessageBoxIcon.Information);
    }

    private void ClosingForm(object sender, FormClosingEventArgs args)
    {
        if (corrections.Busy) { args.Cancel=true; MessageBox.Show(this,"Wait for the collar review or file update to finish before closing.","Collar update in progress",MessageBoxButtons.OK,MessageBoxIcon.Information); return; }
        if (currentState == "running" && MessageBox.Show(this, "A check is still running. Closing will stop this run. Close the checker?", "Stop current check?", MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) { args.Cancel = true; return; }
        closing = true; pollTimer.Stop();
        try { SaveSettings(ConfigJson()); } catch { }
        StopBridge();
    }

    private void StopBridge()
    {
        pollTimer.Stop();
        if (client != null) { client.Dispose(); client = null; }
        if (bridgeJob != null) { bridgeJob.Dispose(); bridgeJob = null; }
        if (bridge != null) { try { if (!bridge.HasExited) bridge.Kill(); } catch { } bridge.Dispose(); bridge = null; }
        sessionKey = ""; port = 0; bridgeConfig = "";
    }

    private async Task<string> ResponseError(HttpResponseMessage response)
    {
        try { var body = Parse(await response.Content.ReadAsStringAsync()); string error = TextOf(body, "error"); if (error != "") return error; }
        catch { }
        return "The local checker returned HTTP " + (int)response.StatusCode + ". Reconnect and try again.";
    }

    private Dictionary<string, object> Parse(string input) { return json.DeserializeObject(input) as Dictionary<string, object> ?? new Dictionary<string, object>(); }
    private static string ProfileOf(Dictionary<string, object> value, string fallback)
    {
        string profile = TextOf(value, "profile"); if (profile == "ironbark" || profile == "carborough") return profile;
        string site = TextOf(value, "site_name") + " " + TextOf(value, "site");
        if (site.IndexOf("carborough", StringComparison.OrdinalIgnoreCase) >= 0) return "carborough";
        if (site.IndexOf("ironbark", StringComparison.OrdinalIgnoreCase) >= 0) return "ironbark";
        return fallback;
    }
    internal static Dictionary<string, object> ObjectOf(Dictionary<string, object> obj, string key) { object value; return obj.TryGetValue(key, out value) ? value as Dictionary<string, object> ?? new Dictionary<string, object>() : new Dictionary<string, object>(); }
    internal static string TextOf(Dictionary<string, object> obj, string key) { object value; return obj.TryGetValue(key, out value) && value != null ? Convert.ToString(value) : ""; }
    internal static int NumberOf(Dictionary<string, object> obj, string key) { double number; return Double.TryParse(TextOf(obj, key), System.Globalization.NumberStyles.Any, System.Globalization.CultureInfo.InvariantCulture, out number) ? (int)number : 0; }
    internal static IEnumerable<Dictionary<string, object>> AsObjects(object raw)
    {
        var items = raw as IEnumerable; if (items == null || raw is string) yield break;
        foreach (object item in items) { var obj = item as Dictionary<string, object>; if (obj != null) yield return obj; }
    }
    private static string Quote(string text)
    {
        var result = new StringBuilder("\""); int slashes = 0;
        foreach (char c in text) { if (c == '\\') { slashes++; continue; } if (c == '"') { result.Append('\\', slashes * 2 + 1); result.Append(c); } else { result.Append('\\', slashes); result.Append(c); } slashes = 0; }
        result.Append('\\', slashes * 2); return result.Append('"').ToString();
    }
}

internal enum ChecklistMark { Empty, Performed, NotApplicable, NotConfigured, NotChecked }

internal sealed class TailCheckSummary
{
    public bool Present { get; private set; }
    public bool Supported { get; private set; }
    public int Total { get; private set; }
    public int WorkbookErrors { get; private set; }
    public TailCheckSummary(Dictionary<string, object> summary)
    {
        object supported;
        Present = summary != null && summary.TryGetValue("supported", out supported) && supported is bool;
        Supported = Present && Object.Equals(summary["supported"], true);
        Total = summary == null ? 0 : Math.Max(0, CheckerForm.NumberOf(summary, "total"));
        WorkbookErrors = summary == null ? 0 : Math.Max(0, CheckerForm.NumberOf(summary, "workbook_errors"));
    }
    public ChecklistMark Mark
    {
        get { return !Present ? ChecklistMark.NotChecked : !Supported ? ChecklistMark.NotConfigured : Total > 0 ? ChecklistMark.Performed : WorkbookErrors > 0 ? ChecklistMark.NotChecked : ChecklistMark.NotApplicable; }
    }
}

// Tracks execution coverage only. Pass/fail findings deliberately do not enter
// this state: an executed check can produce exceptions and is still performed.
internal sealed class ChecklistState
{
    public string Profile { get; private set; }
    public bool Verified { get; private set; }
    public bool HistorySelected { get; private set; }
    public bool WaitingForNewRun { get; private set; }
    private int collarTotal, gasTotal;
    private TailCheckSummary tailSummary = new TailCheckSummary(null);
    private string lastObservedState = "idle";

    public ChecklistState() { Reset("ironbark"); }
    private void Clear(string profile) { Profile = profile == "carborough" ? "carborough" : "ironbark"; Verified = false; HistorySelected = false; WaitingForNewRun = false; collarTotal = 0; gasTotal = 0; tailSummary = new TailCheckSummary(null); }
    public void Reset(string profile) { Clear(profile); lastObservedState = "idle"; }
    public void BeginRun(string profile) { Clear(profile); WaitingForNewRun = true; lastObservedState = "starting"; }
    public void Failed(string profile) { Clear(profile); WaitingForNewRun = true; lastObservedState = "failed"; }
    public void Disconnected() { if (!Verified) { Clear(Profile); WaitingForNewRun = true; } }

    public void ApplyStatus(string state, bool verifiedCompleted, string profile, int collars, int gases, Dictionary<string, object> tails = null)
    {
        bool newFailure = state == "failed" && lastObservedState != "failed";
        lastObservedState = state;
        if (HistorySelected && state != "running" && !newFailure) return;
        if (state == "running") { Clear(profile); return; }
        if (state == "failed") { Failed(profile); return; }
        if (WaitingForNewRun) return;
        if (state == "complete" && verifiedCompleted) { SetCompleted(profile, collars, gases, tails); return; }
        Clear(profile);
    }
    public void SelectHistory(bool verifiedCompleted, string profile, int collars, int gases, Dictionary<string, object> tails = null)
    {
        Clear(profile);
        if (!verifiedCompleted) return;
        SetCompleted(profile, collars, gases, tails); HistorySelected = true;
    }
    private void SetCompleted(string profile, int collars, int gases, Dictionary<string, object> tails) { Profile = profile == "carborough" ? "carborough" : "ironbark"; Verified = true; collarTotal = Math.Max(0, collars); gasTotal = Math.Max(0, gases); tailSummary = new TailCheckSummary(tails); }
    public static bool IsVerifiedCompletion(Dictionary<string, object> status)
    {
        object state, runId, summary;
        return status.TryGetValue("state", out state) && Object.Equals(state, "complete") && status.TryGetValue("run_id", out runId) && !String.IsNullOrWhiteSpace(Convert.ToString(runId)) && status.TryGetValue("summary", out summary) && summary is Dictionary<string, object> && ((Dictionary<string, object>)summary).Count > 0;
    }
    public ChecklistMark Mark(int index)
    {
        if (index < 0 || index >= 18) throw new ArgumentOutOfRangeException("index");
        if (index >= 12) return Verified ? tailSummary.Mark : Profile == "carborough" ? ChecklistMark.NotConfigured : ChecklistMark.Empty;
        if (!Verified) return ChecklistMark.Empty;
        if (index == 0 || index == 11) return ChecklistMark.Performed;
        return (index <= 5 ? collarTotal > 0 : gasTotal > 0) ? ChecklistMark.Performed : ChecklistMark.NotApplicable;
    }
    public string[] Labels
    {
        get { return new string[] { "Source freshness & local copies", "Final pickup details", "Master collar IDs & duplicates", "Master XYZ vs final survey", "CAD collar XYZ vs final survey", "CAD bore labels & positions", Profile == "carborough" ? "Weighted-average gas available" : "Highest gas sample available", "Gas sample coverage (minimum 3)", "Register maximum vs samples", "CAD gas value vs register", "Gas label positions & ambiguity", "Report verification & evidence", "Coal seam roof RL", "Coal seam roof depth", "Coal seam thickness", "Tail intersection easting (X)", "Tail intersection northing (Y)", "Tail intersection elevation (Z)" }; }
    }
}

internal sealed class CoveragePanel : UserControl
{
    private readonly Button toggle = new Button();
    private readonly Label caption = new Label();
    private readonly TableLayoutPanel items = new TableLayoutPanel();
    private readonly Panel itemsHost = new Panel();
    private readonly Label[] labels = new Label[18];
    private readonly ToolTip tips = new ToolTip();
    private ChecklistState state;
    public bool Expanded { get; private set; }
    public event EventHandler ExpandedChanged;
    public CoveragePanel()
    {
        DoubleBuffered = true; BackColor = Color.White; Padding = new Padding(9, 2, 9, 3);
        var layout = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 1, RowCount = 3, Margin = new Padding(0) };
        layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100)); layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 23)); layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 21)); layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        toggle.Dock = DockStyle.Fill; toggle.UseMnemonic = false; toggle.FlatStyle = FlatStyle.Flat; toggle.FlatAppearance.BorderSize = 0; toggle.TextAlign = ContentAlignment.MiddleLeft; toggle.Font = new Font("Segoe UI", 9F, FontStyle.Bold); toggle.ForeColor = CheckerForm.Green; toggle.Margin = new Padding(0); toggle.Padding = new Padding(0); toggle.Cursor = Cursors.Hand; toggle.BackColor = Color.White;
        toggle.Click += delegate { Expanded = !Expanded; itemsHost.Visible = Expanded; SetState(state); if (ExpandedChanged != null) ExpandedChanged(this, EventArgs.Empty); };
        caption.Text = "Ticks show checks performed; findings show the results."; caption.UseMnemonic = false; caption.Dock = DockStyle.Fill; caption.Margin = new Padding(2, 2, 0, 0); caption.ForeColor = CheckerForm.Muted; caption.Font = new Font("Segoe UI", 8F);
        itemsHost.Dock = DockStyle.Fill; itemsHost.AutoScroll = true; itemsHost.Visible = false; itemsHost.Margin = new Padding(0);
        items.Dock = DockStyle.Top; items.Height = 138; items.Margin = new Padding(0); items.ColumnCount = 3; items.RowCount = 6;
        for (int column = 0; column < 3; column++) items.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100F / 3));
        for (int row = 0; row < 6; row++) items.RowStyles.Add(new RowStyle(SizeType.Percent, 100F / 6));
        for (int i = 0; i < labels.Length; i++)
        {
            labels[i] = new Label { Dock = DockStyle.Fill, AutoEllipsis = true, UseMnemonic = false, Margin = new Padding(2, 0, 6, 0), TextAlign = ContentAlignment.MiddleLeft, Font = new Font("Segoe UI", 8.5F), ForeColor = CheckerForm.Ink, TabStop = false };
            items.Controls.Add(labels[i], i / 6, i % 6);
        }
        itemsHost.Controls.Add(items); layout.Controls.Add(toggle, 0, 0); layout.Controls.Add(caption, 0, 1); layout.Controls.Add(itemsHost, 0, 2); Controls.Add(layout);
        SetState(new ChecklistState());
    }
    public void SetState(ChecklistState value)
    {
        state = value ?? new ChecklistState(); string[] text = state.Labels;
        int performed = 0, notApplicable = 0, notConfigured = 0, notChecked = 0;
        for (int i = 0; i < labels.Length; i++)
        {
            ChecklistMark mark = state.Mark(i);
            string symbol = mark == ChecklistMark.Performed ? "✓" : mark == ChecklistMark.NotApplicable || mark == ChecklistMark.NotConfigured ? "—" : "□";
            if (mark == ChecklistMark.Performed) performed++; if (mark == ChecklistMark.NotApplicable) notApplicable++;
            if (mark == ChecklistMark.NotConfigured) notConfigured++; if (mark == ChecklistMark.NotChecked) notChecked++;
            labels[i].Text = symbol + "  " + text[i]; labels[i].ForeColor = mark == ChecklistMark.Performed ? CheckerForm.Green : mark == ChecklistMark.Empty ? CheckerForm.Ink : CheckerForm.Muted;
            string detail = mark == ChecklistMark.NotConfigured ? "Not configured: no coal seam tail source is configured for this site." : mark == ChecklistMark.NotChecked ? "Not checked in this run. Check tail source findings or run the updated checker." : mark == ChecklistMark.NotApplicable ? "Not applicable: no records in this check group." : mark == ChecklistMark.Performed ? "Check performed. Review findings for its result." : "Awaiting a verified completed run.";
            if (i == 2) detail += " Matches recognized borehole IDs and preserves their suffixes; it does not validate every rejected identifier.";
            if (i == 6) detail += state.Profile == "carborough" ? " Uses the stored weighted average from the 1.34 ARD block, otherwise 1.35; it is not recomputed. The highest duplicate row is used." : " Uses the highest numeric gas sample across the sample rows.";
            if (i == 10) detail += " Checks the nearest base-map-label linkage, not surveyed absolute gas-plot accuracy.";
            if (i >= 12) detail += " Ironbark compares Leichhardt seam workbook intervals with the base-map tail annotations and roof-intercept POINT.";
            tips.SetToolTip(labels[i], text[i] + "\n" + detail);
        }
        string site = state.Profile == "carborough" ? "Carborough Downs" : "Ironbark";
        toggle.Text = (Expanded ? "▾ " : "▸ ") + (state.Verified ? "Checks performed · " + site + " · " + performed + " performed" + (notApplicable > 0 ? " · " + notApplicable + " not applicable" : "") + (notConfigured > 0 ? " · Coal seam / tails not configured" : "") + (notChecked > 0 ? " · Coal seam / tails not checked" : "") : "Checks covered · " + site + (notConfigured > 0 ? " · Coal seam / tails not configured" : ""));
        toggle.AccessibleName = "Checks covered. " + (Expanded ? "Collapse checklist" : "Expand checklist");
    }
    protected override void OnPaint(PaintEventArgs e) { base.OnPaint(e); using (var border = new Pen(CheckerForm.Line)) e.Graphics.DrawRectangle(border, 0, 0, Width - 1, Height - 1); }
    protected override void Dispose(bool disposing) { if (disposing) tips.Dispose(); base.Dispose(disposing); }
}

internal sealed class RunItem
{
    public readonly Dictionary<string, object> Data;
    public RunItem(Dictionary<string, object> data) { Data = data; }
    public string SiteName
    {
        get { string name = CheckerForm.TextOf(Data, "site_name"); if (name != "") return name; string site = CheckerForm.TextOf(Data, "site"); return site == "carborough" ? "Carborough Downs" : site == "ironbark" || site == "" ? "Ironbark" : site; }
    }
    public string DateLabel { get { DateTime date; string value = CheckerForm.TextOf(Data, "generated_at"); return DateTime.TryParse(value, out date) ? date.ToLocalTime().ToString("dd MMM yyyy  HH:mm") : CheckerForm.TextOf(Data, "run_id"); } }
    public override string ToString() { return SiteName + " · " + DateLabel; }
}

internal static class ExcelConverter
{
    // This command is a bounded worker launched by the Node audit runner. It never
    // attaches to an existing Excel process or receives DrillOps credentials.
    public static int Convert(string inputArgument, string outputArgument)
    {
        object application = null, workbooks = null, blank = null, workbook = null;
        OwnedProcessJob excelJob = null;
        bool ownsExcel = false;
        string temporaryOutput = null;
        try
        {
            string input = LocalPath(inputArgument), output = LocalPath(outputArgument);
            if (!String.Equals(Path.GetExtension(input), ".xls", StringComparison.OrdinalIgnoreCase) || !File.Exists(input)) throw new IOException("The XLS input copy is unavailable.");
            if (!String.Equals(Path.GetExtension(output), ".xlsx", StringComparison.OrdinalIgnoreCase) || File.Exists(output)) throw new IOException("Choose a new XLSX output path.");
            if (!Directory.Exists(Path.GetDirectoryName(output))) throw new IOException("The XLSX output folder is unavailable.");
            string inputHash = HashFile(input);
            var existing = new HashSet<int>();
            foreach (var process in Process.GetProcessesByName("EXCEL")) { using (process) existing.Add(process.Id); }
            Type excelType = Type.GetTypeFromProgID("Excel.Application");
            if (excelType == null) throw new IOException("Microsoft Excel must be installed to read this legacy XLS register.");
            application = Activator.CreateInstance(excelType);
            dynamic excel = application;
            int window = (int)excel.Hwnd;
            uint processId;
            if (window == 0 || GetWindowThreadProcessId(new IntPtr(window), out processId) == 0 || processId == 0) throw new IOException("Could not identify the new Excel conversion process.");
            if (existing.Contains((int)processId)) throw new IOException("Excel reused an existing session. Conversion stopped to protect open workbooks.");
            using (var process = Process.GetProcessById((int)processId))
            {
                if (!String.Equals(process.ProcessName, "EXCEL", StringComparison.OrdinalIgnoreCase)) throw new IOException("The Excel conversion process could not be verified.");
                ownsExcel = true;
                excelJob = new OwnedProcessJob(process);
            }
            excel.Visible = false;
            excel.AutomationSecurity = 3;
            excel.EnableEvents = false;
            excel.DisplayAlerts = false;
            excel.AskToUpdateLinks = false;
            excel.ScreenUpdating = false;
            workbooks = excel.Workbooks;
            dynamic books = workbooks;
            // Excel needs a workbook before Calculation can be set reliably.
            blank = books.Add(-4167);
            excel.Calculation = -4135;
            excel.CalculateBeforeSave = false;
            object missing = Type.Missing;
            workbook = books.Open(input, 0, true, missing, missing, missing, true, missing, missing, false, false, missing, false, true, 0);
            dynamic source = workbook;
            source.CheckCompatibility = false;
            temporaryOutput = Path.Combine(Path.GetDirectoryName(output), ".drillops-convert-" + Guid.NewGuid().ToString("N") + ".xlsx");
            source.SaveAs(temporaryOutput, 51, missing, missing, false, false, 1, 2, false, missing, missing, true);
            source.Close(false, missing, missing); Release(ref workbook);
            ((dynamic)blank).Close(false, missing, missing); Release(ref blank);
            excel.Quit();
            if (!String.Equals(inputHash, HashFile(input), StringComparison.Ordinal)) throw new IOException("The XLS copy changed during conversion; the result was rejected.");
            if (!File.Exists(temporaryOutput) || new FileInfo(temporaryOutput).Length == 0) throw new IOException("Excel did not create a valid XLSX output.");
            File.Move(temporaryOutput, output); temporaryOutput = null;
            return 0;
        }
        catch (Exception error)
        {
            string message = error.Message.Replace('\r', ' ').Replace('\n', ' ');
            Console.Error.WriteLine("XLS conversion failed: " + message);
            return 1;
        }
        finally
        {
            if (ownsExcel)
            {
                try { if (workbook != null) ((dynamic)workbook).Close(false, Type.Missing, Type.Missing); } catch { }
                try { if (blank != null) ((dynamic)blank).Close(false, Type.Missing, Type.Missing); } catch { }
                try { if (application != null) ((dynamic)application).Quit(); } catch { }
            }
            Release(ref workbook); Release(ref blank); Release(ref workbooks); Release(ref application);
            if (excelJob != null) excelJob.Dispose();
            if (temporaryOutput != null) { try { if (File.Exists(temporaryOutput)) File.Delete(temporaryOutput); } catch { } }
        }
    }
    private static string LocalPath(string argument)
    {
        if (String.IsNullOrWhiteSpace(argument) || !Path.IsPathRooted(argument)) throw new IOException("Conversion paths must identify local files.");
        string path = Path.GetFullPath(argument);
        if (path.StartsWith(@"\\", StringComparison.Ordinal) || new DriveInfo(Path.GetPathRoot(path)).DriveType != DriveType.Fixed) throw new IOException("Copy the XLS into the local audit run before converting it.");
        for (string ancestor = path; !String.IsNullOrEmpty(ancestor); ancestor = Path.GetDirectoryName(ancestor))
            if ((File.Exists(ancestor) || Directory.Exists(ancestor)) && (File.GetAttributes(ancestor) & FileAttributes.ReparsePoint) != 0) throw new IOException("Conversion paths cannot use redirected files or folders.");
        return path;
    }
    private static string HashFile(string path) { using (var stream = File.OpenRead(path)) using (var sha = SHA256.Create()) return BitConverter.ToString(sha.ComputeHash(stream)); }
    private static void Release(ref object value) { try { if (value != null && Marshal.IsComObject(value)) Marshal.FinalReleaseComObject(value); } catch { } finally { value = null; } }
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr window, out uint processId);
}

internal sealed class MetricCard : Control
{
    private readonly string caption;
    private int total, passed, exceptions, review, workbookErrors;
    private string unavailable = "", explanation = "";
    public MetricCard(string title) { caption = title; DoubleBuffered = true; BackColor = Color.White; }
    public void SetCounts(Dictionary<string, object> counts) { total = CheckerForm.NumberOf(counts, "total"); passed = CheckerForm.NumberOf(counts, "passed"); exceptions = CheckerForm.NumberOf(counts, "exceptions"); review = CheckerForm.NumberOf(counts, "review"); workbookErrors = CheckerForm.NumberOf(counts, "workbook_errors"); unavailable = ""; explanation = ""; Invalidate(); }
    public void SetUnavailable(string status, string detail) { total = passed = exceptions = review = workbookErrors = 0; unavailable = status; explanation = detail; Invalidate(); }
    protected override void OnPaint(PaintEventArgs e)
    {
        base.OnPaint(e); var g = e.Graphics; g.SmoothingMode = SmoothingMode.AntiAlias;
        using (var border = new Pen(CheckerForm.Line)) g.DrawRectangle(border, 0, 0, Width - 1, Height - 1);
        float scale = DeviceDpiFactor(); float diameter = Math.Min(76 * scale, Height - 26 * scale); float left = 14 * scale, top = (Height - diameter) / 2;
        var arc = new RectangleF(left, top, diameter, diameter);
        using (var pen = new Pen(CheckerForm.Line, 9 * scale)) g.DrawEllipse(pen, arc);
        if (total > 0)
        {
            float start = -90;
            int[] numbers = { passed, exceptions, review }; Color[] colours = { CheckerForm.Green, Color.FromArgb(183, 94, 69), Color.FromArgb(191, 155, 81) };
            for (int i = 0; i < numbers.Length; i++) { float sweep = Math.Min(360, numbers[i] * 360F / total); if (sweep > 0) using (var pen = new Pen(colours[i], 9 * scale)) g.DrawArc(pen, arc, start, sweep); start += sweep; }
        }
        using (var numberFont = new Font("Segoe UI", 16F, FontStyle.Bold)) using (var smallFont = new Font("Segoe UI", 8F)) using (var titleFont = new Font("Segoe UI", 10F, FontStyle.Bold)) using (var textFont = new Font("Segoe UI", 8.5F)) using (var ink = new SolidBrush(CheckerForm.Ink)) using (var muted = new SolidBrush(CheckerForm.Muted)) using (var warning = new SolidBrush(Color.FromArgb(139, 105, 42)))
        {
            using (var centre = new StringFormat { Alignment = StringAlignment.Center, LineAlignment = StringAlignment.Center })
            {
                g.DrawString(total == 0 ? "—" : Math.Round(passed * 100.0 / total).ToString() + "%", numberFont, ink, new RectangleF(left, top + diameter * .19F, diameter, diameter * .48F), centre);
                g.DrawString(unavailable == "" ? "passed" : "", smallFont, muted, new RectangleF(left, top + diameter * .57F, diameter, diameter * .23F), centre);
            }
            float x = left + diameter + 15 * scale, y = 14 * scale, width = Math.Max(1, Width - x - 10 * scale);
            g.DrawString(caption, titleFont, ink, new RectangleF(x, y, width, 22 * scale));
            if (unavailable != "")
            {
                g.DrawString(unavailable, textFont, muted, new RectangleF(x, y + 27 * scale, width, 20 * scale));
                g.DrawString(explanation, smallFont, muted, new RectangleF(x, y + 50 * scale, width, Height - y - 53 * scale));
            }
            else
            {
                g.DrawString(total.ToString("N0") + " checks", textFont, muted, new RectangleF(x, y + 23 * scale, width, 18 * scale));
                g.DrawString(passed + " passed · " + exceptions + " exceptions", textFont, ink, new RectangleF(x, y + 43 * scale, width, 18 * scale));
                g.DrawString(review + " review", textFont, ink, new RectangleF(x, y + 61 * scale, width, 18 * scale));
                if (workbookErrors > 0) g.DrawString(workbookErrors + " source files need review", smallFont, warning, new RectangleF(x, y + 79 * scale, width, 18 * scale));
            }
        }
    }
    private float DeviceDpiFactor() { using (var graphics = CreateGraphics()) return graphics.DpiX / 96F; }
}

// A job owns only the bridge launched above and its descendants. Closing the native
// checker also ends its worker processes, including an in-progress Core Console.
internal sealed class OwnedProcessJob : IDisposable
{
    private IntPtr handle;
    public OwnedProcessJob(Process child)
    {
        handle = CreateJobObject(IntPtr.Zero, null);
        if (handle == IntPtr.Zero) { child.Kill(); throw new IOException("Could not create the local checker process group."); }
        var limits = new JobExtendedLimits(); limits.BasicLimitInformation.LimitFlags = 0x2000;
        int size = Marshal.SizeOf(typeof(JobExtendedLimits)); IntPtr memory = Marshal.AllocHGlobal(size);
        try
        {
            Marshal.StructureToPtr(limits, memory, false);
            if (!SetInformationJobObject(handle, 9, memory, (uint)size) || !AssignProcessToJobObject(handle, child.Handle)) { child.Kill(); Dispose(); throw new IOException("Could not secure the local checker process group."); }
        }
        finally { Marshal.FreeHGlobal(memory); }
    }
    public void Dispose() { if (handle != IntPtr.Zero) { CloseHandle(handle); handle = IntPtr.Zero; } }
    [StructLayout(LayoutKind.Sequential)] private struct JobBasicLimits { public long PerProcessUserTimeLimit, PerJobUserTimeLimit; public uint LimitFlags; public UIntPtr MinimumWorkingSetSize, MaximumWorkingSetSize; public uint ActiveProcessLimit; public UIntPtr Affinity; public uint PriorityClass, SchedulingClass; }
    [StructLayout(LayoutKind.Sequential)] private struct IoCounters { public ulong ReadOperationCount, WriteOperationCount, OtherOperationCount, ReadTransferCount, WriteTransferCount, OtherTransferCount; }
    [StructLayout(LayoutKind.Sequential)] private struct JobExtendedLimits { public JobBasicLimits BasicLimitInformation; public IoCounters IoInfo; public UIntPtr ProcessMemoryLimit, JobMemoryLimit, PeakProcessMemoryUsed, PeakJobMemoryUsed; }
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] private static extern IntPtr CreateJobObject(IntPtr attributes, string name);
    [DllImport("kernel32.dll")] [return: MarshalAs(UnmanagedType.Bool)] private static extern bool SetInformationJobObject(IntPtr job, int infoClass, IntPtr info, uint length);
    [DllImport("kernel32.dll")] [return: MarshalAs(UnmanagedType.Bool)] private static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
    [DllImport("kernel32.dll")] [return: MarshalAs(UnmanagedType.Bool)] private static extern bool CloseHandle(IntPtr value);
}
