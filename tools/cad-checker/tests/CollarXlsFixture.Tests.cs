using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Web.Script.Serialization;

internal static class CollarXlsFixtureTests
{
    private static int assertions;
    private static void Check(bool value,string text) { assertions++;if(!value)throw new Exception(text); }
    [STAThread]
    public static int Main()
    {
        string folder=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"DrillOps","CAD QAQC","corrections","transactions","fixture-"+Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(folder); string input=Path.Combine(folder,"input.xls"),output=Path.Combine(folder,"output.xls"),request=Path.Combine(folder,"request.json");
        try
        {
            CreateFixture(input);string original=Hash(input);
            WriteRequest(request,input,output,original,"B2",100,101.25);
            Check(CollarXlsPatch.Run(request)==0,"Valid staged XLS correction succeeds");Check(File.Exists(output),"New XLS created");Check(Hash(input)==original,"Input fixture unchanged");
            string outputHash=Hash(output);
            Check(CollarXlsPatch.Run(request)!=0,"Existing output rejected");Check(Hash(output)==outputHash,"Existing output preserved after rejection");
            string formulaOutput=Path.Combine(folder,"formula.xls");WriteRequest(request,input,formulaOutput,original,"E2",300,400);
            Check(CollarXlsPatch.Run(request)!=0,"Formula target rejected");Check(!File.Exists(formulaOutput),"No output for formula replacement");
            string wrongOutput=Path.Combine(folder,"wrong.xls");WriteRequest(request,input,wrongOutput,original,"B2",999,101);
            Check(CollarXlsPatch.Run(request)!=0,"Stale old cell value rejected");Check(!File.Exists(wrongOutput),"No output for old-value mismatch");
            Check(Hash(input)==original,"All failed attempts preserve input");
            Console.WriteLine("Staged XLS preservation tests passed: "+assertions+" assertions. Fixture folder: "+folder);return 0;
        }
        catch(Exception error) { Console.Error.WriteLine(error.Message+" Fixture retained at "+folder);return 1; }
    }
    private static void WriteRequest(string path,string input,string output,string hash,string address,object expected,object value)
    {
        var data=new Dictionary<string,object>{{"inputPath",input},{"outputPath",output},{"expectedInputSha256",hash},{"sheet","Collars"},{"cells",new object[]{new Dictionary<string,object>{{"address",address},{"expected",expected},{"value",value}}}}};
        File.WriteAllText(path,new JavaScriptSerializer().Serialize(data),new UTF8Encoding(false));
    }
    private static void CreateFixture(string path)
    {
        object excel=null,books=null,book=null,sheet=null;OwnedProcessJob job=null;bool owned=false;
        var existing=new HashSet<int>();foreach(var p in Process.GetProcessesByName("EXCEL"))using(p)existing.Add(p.Id);
        try
        {
            excel=Activator.CreateInstance(Type.GetTypeFromProgID("Excel.Application"));dynamic app=excel;uint pid;int hwnd=(int)app.Hwnd;
            if(hwnd==0||GetWindowThreadProcessId(new IntPtr(hwnd),out pid)==0||existing.Contains((int)pid))throw new Exception("A new isolated Excel process is required for the fixture.");
            using(var process=Process.GetProcessById((int)pid)){owned=true;job=new OwnedProcessJob(process);}
            app.Visible=false;app.AutomationSecurity=3;app.EnableEvents=false;app.DisplayAlerts=false;app.AskToUpdateLinks=false;
            books=app.Workbooks;book=((dynamic)books).Add(-4167);sheet=((dynamic)book).Worksheets[1];dynamic ws=sheet;ws.Name="Collars";
            Set(ws,"A1","Borehole");Set(ws,"B1","Easting");Set(ws,"C1","Northing");Set(ws,"D1","RL");
            Set(ws,"A2","IB-DEMO-01");Set(ws,"B2",100);Set(ws,"C2",200);Set(ws,"D2",300);
            object cell=ws.Range["B2"];try{((dynamic)cell).NumberFormat="0.000";}finally{Release(ref cell);}
            cell=ws.Range["E2"];try{((dynamic)cell).Formula="=B2+C2";}finally{Release(ref cell);}
            ((dynamic)book).SaveAs(path,56,Type.Missing,Type.Missing,false,false,1,2,false,Type.Missing,Type.Missing,true);
            ((dynamic)book).Close(false,Type.Missing,Type.Missing);Release(ref book);app.Quit();
        }
        finally
        {
            if(owned){try{if(book!=null)((dynamic)book).Close(false,Type.Missing,Type.Missing);}catch{}try{if(excel!=null)((dynamic)excel).Quit();}catch{}}
            Release(ref sheet);Release(ref book);Release(ref books);Release(ref excel);if(job!=null)job.Dispose();
        }
    }
    private static void Set(dynamic sheet,string address,object value){object cell=null;try{cell=sheet.Range[address];((dynamic)cell).Value2=value;}finally{Release(ref cell);}}
    private static string Hash(string path){using(var stream=File.OpenRead(path))using(var sha=SHA256.Create())return BitConverter.ToString(sha.ComputeHash(stream)).Replace("-","");}
    private static void Release(ref object value){try{if(value!=null&&Marshal.IsComObject(value))Marshal.FinalReleaseComObject(value);}catch{}finally{value=null;}}
    [DllImport("user32.dll")]private static extern uint GetWindowThreadProcessId(IntPtr window,out uint pid);
}
