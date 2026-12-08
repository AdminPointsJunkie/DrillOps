using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using System.Xml;

// This worker handles only local transaction copies. It never opens a network
// original for writing and never attaches to the user's existing Excel session.
internal static class CollarXlsPatch
{
    private sealed class Patch { public string Address; public object Expected; public double Value; }
    private static readonly string TransactionRoot=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"DrillOps","CAD QAQC","corrections","transactions");
    public static int Run(string requestArgument)
    {
        object application=null,workbooks=null,blank=null,workbook=null,sheet=null;
        OwnedProcessJob job=null; bool owned=false; string output=null,temporaryOutput=null;
        var json=new JavaScriptSerializer { MaxJsonLength=16*1024*1024 };
        try
        {
            string requestPath=LocalTransactionPath(requestArgument,TransactionRoot);
            var request=json.DeserializeObject(File.ReadAllText(requestPath)) as Dictionary<string,object>;
            if(request==null)throw new IOException("The XLS patch request is invalid.");
            string folder=Path.GetDirectoryName(requestPath);
            string input=LocalTransactionPath(Text(request,"inputPath"),folder);
            output=LocalTransactionPath(Text(request,"outputPath"),folder);
            if(!String.Equals(Path.GetExtension(input),".xls",StringComparison.OrdinalIgnoreCase)||!File.Exists(input))throw new IOException("A staged XLS input is required.");
            if(!String.Equals(Path.GetExtension(output),".xls",StringComparison.OrdinalIgnoreCase)||File.Exists(output)||String.Equals(input,output,StringComparison.OrdinalIgnoreCase))throw new IOException("Choose a new staged XLS output.");
            if(!Directory.Exists(Path.GetDirectoryName(output)))throw new IOException("The staged output directory is unavailable.");
            string expectedHash=Text(request,"expectedInputSha256");
            if(!Regex.IsMatch(expectedHash,"^[a-fA-F0-9]{64}$")||!String.Equals(Hash(input),expectedHash,StringComparison.OrdinalIgnoreCase))throw new IOException("The staged XLS changed before patching.");
            string sheetName=Text(request,"sheet");
            if(sheetName=="")throw new IOException("An exact worksheet name is required.");
            var patches=ParseCells(request);
            var existing=new HashSet<int>(); foreach(var p in Process.GetProcessesByName("EXCEL"))using(p)existing.Add(p.Id);
            Type type=Type.GetTypeFromProgID("Excel.Application"); if(type==null)throw new IOException("Microsoft Excel is required to preserve the legacy XLS workbook.");
            application=Activator.CreateInstance(type); dynamic excel=application;
            uint pid; int hwnd=(int)excel.Hwnd;
            if(hwnd==0||GetWindowThreadProcessId(new IntPtr(hwnd),out pid)==0||pid==0||existing.Contains((int)pid))throw new IOException("Excel reused an existing session. The patch stopped to protect open workbooks.");
            using(var process=Process.GetProcessById((int)pid)) { if(process.ProcessName!="EXCEL")throw new IOException("The Excel worker could not be identified."); owned=true; job=new OwnedProcessJob(process); }
            excel.Visible=false; excel.AutomationSecurity=3; excel.EnableEvents=false; excel.DisplayAlerts=false; excel.AskToUpdateLinks=false; excel.ScreenUpdating=false;
            workbooks=excel.Workbooks; dynamic books=workbooks; blank=books.Add(-4167); excel.Calculation=-4135; excel.CalculateBeforeSave=false;
            workbook=Open(books,input); dynamic book=workbook;
            string before=Snapshot(book); int format=(int)book.FileFormat;
            sheet=book.Worksheets[sheetName]; dynamic target=sheet;
            if((bool)target.ProtectContents)throw new IOException("The target worksheet is protected.");
            foreach(var patch in patches) ValidateCell(target,patch,false);
            foreach(var patch in patches) SetCell(target,patch.Address,patch.Value);
            temporaryOutput=Path.Combine(Path.GetDirectoryName(output),".drillops-patch-"+Guid.NewGuid().ToString("N")+".xls");
            book.SaveCopyAs(temporaryOutput);
            Release(ref sheet); book.Close(false,Type.Missing,Type.Missing); Release(ref workbook);
            if(!File.Exists(temporaryOutput)||new FileInfo(temporaryOutput).Length==0)throw new IOException("Excel did not create the staged XLS output.");
            workbook=Open(books,temporaryOutput); book=workbook;
            if((int)book.FileFormat!=format)throw new IOException("The staged output changed the workbook format.");
            sheet=book.Worksheets[sheetName]; target=sheet;
            foreach(var patch in patches) ValidateCell(target,patch,true);
            // Restore only in memory, never save this verification workbook.
            // Comparing full XML Spreadsheet snapshots proves every other value,
            // formula, name and cell style is preserved without guessing cell offsets.
            foreach(var patch in patches) SetCell(target,patch.Address,patch.Expected);
            string after=Snapshot(book);
            if(!String.Equals(before,after,StringComparison.Ordinal))throw new IOException("Workbook preservation verification failed. No original file was changed.");
            Release(ref sheet); book.Close(false,Type.Missing,Type.Missing); Release(ref workbook);
            ((dynamic)blank).Close(false,Type.Missing,Type.Missing); Release(ref blank); excel.Quit();
            if(!String.Equals(Hash(input),expectedHash,StringComparison.OrdinalIgnoreCase))throw new IOException("The staged XLS input changed during patching.");
            File.Move(temporaryOutput,output); temporaryOutput=null;
            Console.WriteLine(json.Serialize(new Dictionary<string,object>{{"ok",true},{"outputPath",output},{"outputSha256",Hash(output)},{"verifiedCells",patches.Count},{"requiresRecalculation",true},{"preservationVerified",true}}));
            return 0;
        }
        catch(Exception error)
        {
            Console.WriteLine(json.Serialize(new Dictionary<string,object>{{"ok",false},{"code","XLS_PATCH_FAILED"},{"message",error.Message.Replace('\r',' ').Replace('\n',' ')}}));
            return 1;
        }
        finally
        {
            if(owned)
            {
                try { if(workbook!=null)((dynamic)workbook).Close(false,Type.Missing,Type.Missing); }catch{}
                try { if(blank!=null)((dynamic)blank).Close(false,Type.Missing,Type.Missing); }catch{}
                try { if(application!=null)((dynamic)application).Quit(); }catch{}
            }
            Release(ref sheet); Release(ref workbook); Release(ref blank); Release(ref workbooks); Release(ref application); if(job!=null)job.Dispose();
            if(temporaryOutput!=null) { try { if(File.Exists(temporaryOutput))File.Delete(temporaryOutput); }catch{} }
        }
    }
    private static object Open(dynamic books,string path) { object missing=Type.Missing; return books.Open(path,0,true,missing,missing,missing,true,missing,missing,false,false,missing,false,true,0); }
    private static string Text(Dictionary<string,object> value,string key) { object found; return value.TryGetValue(key,out found)?Convert.ToString(found):""; }
    internal static bool FiniteNumber(object value,out double result)
    {
        result=0; if(value==null||value is bool||value is string||!(value is IConvertible))return false;
        try { result=Convert.ToDouble(value,CultureInfo.InvariantCulture);return !Double.IsNaN(result)&&!Double.IsInfinity(result); }catch{return false;}
    }
    internal static bool SameNumber(object actual,object expected)
    {
        if(expected==null)return actual==null;
        double a,b;return FiniteNumber(actual,out a)&&FiniteNumber(expected,out b)&&a==b;
    }
    private static List<Patch> ParseCells(Dictionary<string,object> request)
    {
        object raw; var rows=request.TryGetValue("cells",out raw)?raw as IEnumerable:null; if(rows==null||raw is string)throw new IOException("Exact XLS cells are required.");
        var patches=new List<Patch>(); var seen=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach(object item in rows)
        {
            var row=item as Dictionary<string,object>; if(row==null)throw new IOException("Invalid XLS cell request.");
            string address=Text(row,"address").ToUpperInvariant(); object value,expected; double number,old;
            if(!Regex.IsMatch(address,"^[A-Z]{1,2}[1-9][0-9]{0,4}$")||!seen.Add(address))throw new IOException("Cell addresses must be unique single XLS cells.");
            if(!row.TryGetValue("value",out value)||!FiniteNumber(value,out number)||!row.TryGetValue("expected",out expected)||(expected!=null&&!FiniteNumber(expected,out old)))throw new IOException("XLS changes require finite numeric values and exact numeric or blank old values.");
            patches.Add(new Patch { Address=address,Expected=expected,Value=number });
        }
        if(patches.Count<1||patches.Count>100)throw new IOException("Choose between one and 100 exact XLS cells.");
        return patches;
    }
    private static void ValidateCell(dynamic sheet,Patch patch,bool updated)
    {
        object cell=null,used=null;
        try
        {
            cell=sheet.Range[patch.Address]; dynamic range=cell; used=sheet.UsedRange; dynamic extent=used;
            if((bool)range.HasFormula)throw new IOException("Formula cell cannot be overwritten: "+patch.Address);
            if((bool)range.MergeCells)throw new IOException("Merged cell cannot be patched: "+patch.Address);
            int row=(int)range.Row,column=(int)range.Column;
            if(row<(int)extent.Row||column<(int)extent.Column||row>=(int)extent.Row+(int)extent.Rows.Count||column>=(int)extent.Column+(int)extent.Columns.Count)throw new IOException("A patch cannot expand the worksheet's used range.");
            if(!SameNumber((object)range.Value2,updated?(object)patch.Value:patch.Expected))throw new IOException("Cell value differs from the reviewed "+(updated?"new":"old")+" value: "+patch.Address);
        }
        finally { Release(ref used);Release(ref cell); }
    }
    private static void SetCell(dynamic sheet,string address,object value) { object cell=null;try{cell=sheet.Range[address];((dynamic)cell).Value2=value;}finally{Release(ref cell);} }
    private static string Snapshot(dynamic book)
    {
        object worksheets=null,names=null,sheets=null; var parts=new List<string>();
        try
        {
            if((bool)book.HasVBProject)throw new IOException("Macro-enabled XLS preservation is not supported by this correction worker.");
            sheets=book.Sheets; worksheets=book.Worksheets;
            int count=(int)((dynamic)worksheets).Count;
            if((int)((dynamic)sheets).Count!=count)throw new IOException("Chart or macro sheets require manual review; no XLS correction was made.");
            parts.Add("format:"+((int)book.FileFormat).ToString(CultureInfo.InvariantCulture));
            names=book.Names;
            for(int i=1;i<=(int)((dynamic)names).Count;i++) { object name=null; try { name=((dynamic)names).Item(i,Type.Missing,Type.Missing);parts.Add("name:"+(string)((dynamic)name).Name+"="+(string)((dynamic)name).RefersTo); }finally{Release(ref name);} }
            for(int i=1;i<=count;i++)
            {
                object sheet=null,used=null,shapes=null;
                try
                {
                    sheet=((dynamic)worksheets)[i]; dynamic ws=sheet; used=ws.UsedRange; dynamic range=used; shapes=ws.Shapes;
                    if((int)((dynamic)shapes).Count>0)throw new IOException("This XLS contains drawing objects that require manual preservation review.");
                    if((double)range.CountLarge>5000000)throw new IOException("The XLS used range is too large for preservation verification.");
                    parts.Add("sheet:"+(string)ws.Name+"|"+(int)ws.Visible+"|"+(bool)ws.ProtectContents+"|"+(string)range.Address);
                    string xml=(string)used.GetType().InvokeMember("Value",System.Reflection.BindingFlags.GetProperty,null,used,new object[]{11});
                    var document=new XmlDocument { XmlResolver=null }; document.LoadXml(xml);
                    var nodes=document.SelectNodes("/*[local-name()='Workbook']/*[local-name()='Styles' or local-name()='Names' or local-name()='Worksheet']");
                    if(nodes==null||nodes.Count==0)throw new IOException("Excel could not expose a complete worksheet preservation snapshot.");
                    foreach(XmlNode node in nodes)parts.Add(node.OuterXml);
                }
                finally { Release(ref shapes);Release(ref used);Release(ref sheet); }
            }
            return String.Join("\n",parts);
        }
        finally { Release(ref names);Release(ref worksheets);Release(ref sheets); }
    }
    internal static string LocalTransactionPath(string path,string parent)
    {
        if(String.IsNullOrWhiteSpace(path)||!Path.IsPathRooted(path))throw new IOException("XLS patches require an absolute local transaction path.");
        string full=Path.GetFullPath(path),root=Path.GetFullPath(parent).TrimEnd(Path.DirectorySeparatorChar)+Path.DirectorySeparatorChar;
        if(!full.StartsWith(root,StringComparison.OrdinalIgnoreCase)||full.StartsWith(@"\\")||new DriveInfo(Path.GetPathRoot(full)).DriveType!=DriveType.Fixed)throw new IOException("XLS patches can access only the local correction transaction directory.");
        for(string current=full;!String.IsNullOrEmpty(current);current=Path.GetDirectoryName(current))
            if((File.Exists(current)||Directory.Exists(current))&&(File.GetAttributes(current)&FileAttributes.ReparsePoint)!=0)throw new IOException("Redirected XLS transaction paths are not allowed.");
        return full;
    }
    private static string Hash(string path) { using(var stream=File.OpenRead(path))using(var sha=SHA256.Create())return BitConverter.ToString(sha.ComputeHash(stream)).Replace("-",""); }
    private static void Release(ref object value) { try{if(value!=null&&Marshal.IsComObject(value))Marshal.FinalReleaseComObject(value);}catch{}finally{value=null;} }
    [DllImport("user32.dll")]private static extern uint GetWindowThreadProcessId(IntPtr window,out uint pid);
}
