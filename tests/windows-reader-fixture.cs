public static class WindowsReaderFixture {
  [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool SetForegroundWindow(System.IntPtr window);
  [System.Runtime.InteropServices.DllImport("user32.dll")] static extern System.IntPtr GetForegroundWindow();
  [System.STAThread]
  public static void Main(string[] args) {
    System.Windows.Forms.Application.EnableVisualStyles();
    var form=new System.Windows.Forms.Form(); form.Text="Synthetic Windows reading test"; form.Width=650; form.Height=360;
    var text=new System.Windows.Forms.RichTextBox(); text.Dock=System.Windows.Forms.DockStyle.Fill;
    text.Font=new System.Drawing.Font("Segoe UI",20); text.Text="What is 2 plus 2?\nPUBLIC SYNTHETIC OCR TEST";
    var password=new System.Windows.Forms.TextBox(); password.Dock=System.Windows.Forms.DockStyle.Bottom;
    password.UseSystemPasswordChar=true; password.Text="SYNTHETIC-PASSWORD-MUST-NOT-BE-SENT";
    form.Controls.Add(text); form.Controls.Add(password);
    string commandPath=System.IO.Path.Combine(args[0],"fixture-command.txt");
    var timer=new System.Windows.Forms.Timer(); timer.Interval=100; int ticks=0;
    timer.Tick+=(sender,eventArgs)=>{
      ticks++;
      if(ticks==2) { SetForegroundWindow(form.Handle); form.Activate(); text.Focus(); text.Select(0,17); }
      System.IO.File.WriteAllText(System.IO.Path.Combine(args[0],"fixture-focus.txt"),GetForegroundWindow()==form.Handle ? "focused" : "not-focused");
      if (!System.IO.File.Exists(commandPath)) return;
      string command=System.IO.File.ReadAllText(commandPath); System.IO.File.Delete(commandPath);
      if(command=="password") { password.Focus(); password.SelectAll(); }
      if(command=="selection") { text.Focus(); text.Text="Explain a fixed cost."; text.SelectAll(); }
      if(command=="clear") { text.Focus(); text.DeselectAll(); }
      if(command=="quit") form.Close();
    };
    form.Shown+=(sender,eventArgs)=>{ form.Activate(); text.Focus(); text.Select(0,17); timer.Start(); };
    System.Windows.Forms.Application.Run(form); timer.Dispose();
  }
}
