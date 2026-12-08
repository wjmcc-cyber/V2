using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Automation;

namespace ContextOverlay {
  public sealed class ForegroundApp {
    public string Path;
    public int Pid;
    public long Handle;
  }
  public static class WindowsReader {
    public static volatile bool InputClosed;
    public static void MonitorInput() {
      var thread=new System.Threading.Thread(()=>{ try { Console.ReadLine(); } finally { InputClosed=true; } });
      thread.IsBackground=true; thread.Start();
    }
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr handle, out uint pid);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
    [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr handle, IntPtr dc, uint flags);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr handle, out Rect rect);
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
    [StructLayout(LayoutKind.Sequential)] struct Rect { public int Left, Top, Right, Bottom; }
    public static ForegroundApp Foreground() {
      try {
        IntPtr handle=GetForegroundWindow(); uint pid; GetWindowThreadProcessId(handle,out pid);
        using (Process process=Process.GetProcessById((int)pid)) {
          if (process.SessionId != Process.GetCurrentProcess().SessionId) return null;
          return new ForegroundApp { Path=process.MainModule.FileName, Pid=(int)pid, Handle=handle.ToInt64() };
        }
      } catch { return null; }
    }
    public static bool SelectionInProgress() {
      return GetAsyncKeyState(1)<0 || GetAsyncKeyState(2)<0 || GetAsyncKeyState(16)<0 || GetAsyncKeyState(17)<0;
    }
    public static string SelectedText(ForegroundApp app) {
      try {
        AutomationElement element=AutomationElement.FocusedElement;
        for (int depth=0; element!=null && depth<8; depth++) {
          if (element.Current.ProcessId!=app.Pid || element.Current.IsPassword) return "";
          object pattern;
          if (element.TryGetCurrentPattern(TextPattern.Pattern,out pattern)) {
            TextPattern text=(TextPattern)pattern;
            if (text.SupportedTextSelection==System.Windows.Automation.SupportedTextSelection.None) return "";
            StringBuilder result=new StringBuilder();
            foreach (System.Windows.Automation.Text.TextPatternRange range in text.GetSelection()) {
              string part=range.GetText(8001);
              if (result.Length>0) result.Append('\n'); result.Append(part);
              if (result.Length>8000) return "";
            }
            string selected=result.ToString().Trim(); return selected.Length>=3 ? selected : "";
          }
          element=TreeWalker.ControlViewWalker.GetParent(element);
        }
      } catch { }
      return "";
    }
    public static byte[] Capture(ForegroundApp app) {
      ForegroundApp current=Foreground();
      if (current==null || current.Handle!=app.Handle || current.Pid!=app.Pid) throw new InvalidOperationException();
      AutomationElement focus=AutomationElement.FocusedElement;
      if (focus!=null && focus.Current.IsPassword) throw new InvalidOperationException();
      try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch { }
      Rect rect;
      if (!GetWindowRect(new IntPtr(app.Handle),out rect)) throw new InvalidOperationException();
      int width=rect.Right-rect.Left,height=rect.Bottom-rect.Top;
      if (width<1 || height<1 || width>8192 || height>8192 || (long)width*height>24000000) throw new InvalidOperationException();
      using (Bitmap image=new Bitmap(width,height,PixelFormat.Format32bppArgb)) {
        using (Graphics graphics=Graphics.FromImage(image)) {
          IntPtr dc=graphics.GetHdc(); bool ok;
          try { ok=PrintWindow(new IntPtr(app.Handle),dc,2); } finally { graphics.ReleaseHdc(dc); }
          if (!ok) throw new InvalidOperationException();
        }
        int max=Math.Max(width,height); double scale=max>2400 ? 2400.0/max : 1;
        using (Bitmap resized=new Bitmap(image,(int)(width*scale),(int)(height*scale)))
        using (MemoryStream memory=new MemoryStream()) { resized.Save(memory,ImageFormat.Png); return memory.ToArray(); }
      }
    }
  }
}
