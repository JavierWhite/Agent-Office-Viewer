using System;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

internal sealed class Launcher
{
    readonly string root = AppDomain.CurrentDomain.BaseDirectory;
    readonly string node;
    readonly string entry;
    readonly string url;
    readonly string port;
    readonly string state;
    readonly string page;

    Launcher()
    {
        port = Environment.GetEnvironmentVariable("AGENT_OFFICE_PORT") ?? "5180";
        ushort n;
        if (!UInt16.TryParse(port, NumberStyles.None, CultureInfo.InvariantCulture, out n) || n == 0 ||
            n.ToString(CultureInfo.InvariantCulture) != port)
            throw new ArgumentException("AGENT_OFFICE_PORT must be a port number from 1 to 65535.");
        url = "http://127.0.0.1:" + port + "/";
        node = Path.Combine(root, "runtime", "node.exe");
        entry = Path.Combine(root, "server", "start.ts");
        var index = Path.Combine(root, "dist", "index.html");
        foreach (var file in new[]{node, entry, index}) {
            Office.CheckPath(file);
            if (!File.Exists(file)) throw new FileNotFoundException(
                "Part of Agent Office is missing. Extract the entire ZIP or reinstall the application.");
        }
        page = File.ReadAllText(index);
        var id = Office.Digest(new MemoryStream(Encoding.UTF8.GetBytes(node.ToUpperInvariant() + "|" + port)));
        state = Path.Combine(Path.GetTempPath(), "AgentOffice-" + id.Substring(0, 24) + ".pid");
    }

    bool Online()
    {
        var request = (HttpWebRequest)WebRequest.Create(url);
        request.Proxy = null;
        request.AllowAutoRedirect = false;
        request.KeepAlive = false;
        request.Timeout = request.ReadWriteTimeout = 2500;
        try {
            using (var response = (HttpWebResponse)request.GetResponse()) {
                if (response.StatusCode == HttpStatusCode.OK &&
                    response.Headers["Content-Security-Policy"] != null && response.ContentLength <= 65536) {
                    using (var reader = new StreamReader(response.GetResponseStream())) {
                        var buffer = new char[page.Length + 1];
                        if (reader.ReadBlock(buffer, 0, buffer.Length) == page.Length &&
                            new string(buffer, 0, page.Length) == page) return true;
                    }
                }
            }
        }
        catch (WebException ex) {
            if (ex.Response != null) ex.Response.Dispose();
            var cause = ex.GetBaseException() as SocketException;
            if (cause != null && cause.SocketErrorCode == SocketError.ConnectionRefused) return false;
        }
        throw new IOException("Another app or a different build is using port " + port +
            ". Close that app or set AGENT_OFFICE_PORT to an unused port.");
    }

    // Stop only the process we started. A matching localhost page alone is not ownership.
    Process Owner()
    {
        Office.CheckPath(state);
        if (!File.Exists(state)) return null;
        if (new FileInfo(state).Length > 80) throw new IOException("Invalid local server record.");
        var fields = File.ReadAllText(state).Split(' ');
        int pid;
        long ticks;
        // An interrupted write from an older launcher cannot prove ownership.
        // A live endpoint still requires an exact process match. Only a free
        // port and a successful start can produce a replacement record.
        if (fields.Length != 2 ||
            !Int32.TryParse(fields[0], NumberStyles.None, CultureInfo.InvariantCulture, out pid) || pid <= 0 ||
            !Int64.TryParse(fields[1], NumberStyles.None, CultureInfo.InvariantCulture, out ticks) || ticks <= 0)
            return null;
        Process owner;
        try { owner = Process.GetProcessById(pid); }
        catch (ArgumentException) { return null; }
        try {
            // Retain the process handle while checking identity and stopping it.
            if (owner.Handle != IntPtr.Zero && !owner.HasExited && owner.StartTime.ToUniversalTime().Ticks == ticks &&
                String.Equals(owner.MainModule.FileName, node, StringComparison.OrdinalIgnoreCase)) return owner;
        }
        catch { owner.Dispose(); throw; }
        owner.Dispose();
        return null;
    }

    void RecordOwner(Process child)
    {
        string temporary = state + "." + Guid.NewGuid().ToString("N") + ".tmp";
        Office.CheckPath(temporary);
        bool created = false;
        try {
            using (var file = new FileStream(temporary, FileMode.CreateNew, FileAccess.Write, FileShare.None)) {
                created = true;
                using (var writer = new StreamWriter(file))
                    writer.Write(String.Format(CultureInfo.InvariantCulture, "{0} {1}",
                        child.Id, child.StartTime.ToUniversalTime().Ticks));
            }
            Office.CheckPath(state);
            if (File.Exists(state)) File.Replace(temporary, state, null);
            else File.Move(temporary, state);
            created = false;
        }
        finally {
            if (created) File.Delete(temporary);
        }
    }

    void Start()
    {
        using (var existing = Owner()) {
            if (existing != null) throw new IOException("Agent Office is still starting. Please try again shortly.");
        }
        var info = new ProcessStartInfo(node, "\"" + entry + "\"") {
            WorkingDirectory = root, CreateNoWindow = true, UseShellExecute = false
        };
        foreach (var key in new[]{"NODE_OPTIONS", "NODE_PATH", "NODE_COMPILE_CACHE", "NODE_V8_COVERAGE", "NODE_EXTRA_CA_CERTS"})
            info.EnvironmentVariables.Remove(key);
        info.EnvironmentVariables["PATH"] = Path.GetDirectoryName(node) + ";" + info.EnvironmentVariables["PATH"];
        info.EnvironmentVariables["AGENT_OFFICE_PORT"] = port;
        using (var child = Process.Start(info)) {
            try {
                ServerLifetime.Attach(child);
                var timer = Stopwatch.StartNew();
                while (timer.ElapsedMilliseconds < 15000 && !child.WaitForExit(125)) {
                    if (!Online()) continue;
                    if (child.HasExited) break;
                    RecordOwner(child);
                    return;
                }
                throw new IOException("The local server did not start. Re-extract Agent Office or choose another port.");
            }
            catch {
                if (!child.HasExited) child.Kill();
                throw;
            }
        }
    }

    void Stop()
    {
        using (var owner = Owner()) {
            if (owner == null) throw new IOException("This copy did not start the running server. Close it from its original launcher.");
            owner.Kill();
            if (!owner.WaitForExit(5000)) throw new IOException("Server is still shutting down.");
            File.Delete(state);
        }
    }

    static string Browser()
    {
        foreach (var path in new[]{@"Microsoft\Edge\Application\msedge.exe", @"Google\Chrome\Application\chrome.exe"}) {
            foreach (var folder in new[]{Environment.SpecialFolder.ProgramFiles, Environment.SpecialFolder.ProgramFilesX86,
                                        Environment.SpecialFolder.LocalApplicationData}) {
                var location = Environment.GetFolderPath(folder);
                if (String.IsNullOrWhiteSpace(location)) continue;
                var candidate = Path.Combine(location, path);
                if (File.Exists(candidate)) return candidate;
            }
        }
        throw new FileNotFoundException("Desktop mode needs Edge or Chrome. Choose Open in browser instead.");
    }

    internal void Execute(string action)
    {
        var browser = action == "/desktop" ? Browser() : null;
        using (var gate = new Mutex(false, @"Local\AgentOffice-Launch-" + port)) {
            try {
                if (!gate.WaitOne(20000)) throw new IOException("Another launch is in progress.");
            }
            catch (AbandonedMutexException) { }
            try {
                var running = Online();
                if (running) {
                    // Identical UI assets can also be served by another copy.
                    // Never attach a client to a different installation's Live session.
                    using (var owner = Owner()) {
                        if (owner == null) throw new IOException("Another copy of Agent Office is using port " +
                            port + ". Stop it from its launcher or set AGENT_OFFICE_PORT to a different port.");
                    }
                }
                if (action == "/check") {
                    if (!running) throw new IOException("Agent Office is not running.");
                    return;
                }
                if (action == "/stop") {
                    if (running) Stop();
                    else {
                        using (var owner = Owner()) {
                            if (owner != null) throw new IOException(
                                "The server process is still present but is not responding. Try again shortly.");
                        }
                    }
                    return;
                }
                if (!running) Start();
                if (action == "/smoke" && !running) Stop();
                try {
                    if (action == "/desktop") Process.Start(new ProcessStartInfo(browser, "--app=" + url) { UseShellExecute = false });
                    if (action == "/web") Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
                }
                catch (System.ComponentModel.Win32Exception ex) {
                    throw new IOException("Windows could not open the requested view. The server is running at " +
                        url + " Try the other view or choose Stop server in this launcher.", ex);
                }
            }
            finally { gate.ReleaseMutex(); }
        }
    }

    void ShowWindow()
    {
        using (var form = Office.Window(Office.Name, "Open Agent Office",
            "Both views use the same local server. Desktop opens a separate Edge or Chrome app window.", 309)) {
            var desktop = Office.Action(form, "Open desktop", 26, 132, 215, true);
            var web = Office.Action(form, "Open in browser", 253, 132, 217, false);
            var stop = Office.Action(form, "Stop server", 26, 242, 150, false);
            var status = new Label { ForeColor = Office.Dim, AutoSize = false, Text = url +
                "\nThe server stops after its last window closes and work ends.", Location = new Point(26, 188), Size = new Size(444, 49) };
            form.Controls.Add(status);
            form.Controls.Add(new Label { ForeColor = Office.Dim, Text = "v" + Office.Version, TextAlign = ContentAlignment.MiddleRight,
                Location = new Point(336, 244), Size = new Size(134, 35) });
            form.AcceptButton = desktop;
            bool busy = false;
            form.FormClosing += (s, e) => { e.Cancel = busy; };
            foreach (var button in new[]{desktop, web, stop}) {
                var action = button == desktop ? "/desktop" : button == web ? "/web" : "/stop";
                button.Click += async delegate {
                    if (busy) return;
                    if (action == "/stop" && MessageBox.Show("Stop this copy's server and its running helpers? Finish or cancel active work first. Unsaved progress may be lost.",
                        Office.Name, MessageBoxButtons.YesNo, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2) != DialogResult.Yes) return;
                    busy = true;
                    desktop.Enabled = web.Enabled = stop.Enabled = false;
                    status.Text = action == "/stop" ? "Stopping server..." : "Opening your office...";
                    try {
                        await Task.Run(() => Execute(action));
                        status.Text = action == "/stop" ? "Server stopped." : "Running at " + url + "\nYou can close this launcher or use it to stop the server.";
                    }
                    catch (Exception ex) { status.Text = "Could not complete the request."; Office.Error(ex); }
                    finally { desktop.Enabled = web.Enabled = stop.Enabled = true; busy = false; }
                };
            }
            Application.Run(form);
        }
    }

    [STAThread]
    public static int Main(string[] args)
    {
        var action = args.Length == 1 ? args[0].ToLowerInvariant() : "";
        try {
            var app = new Launcher();
            if (args.Length == 0) { Office.Initialize(); app.ShowWindow(); }
            else if (action == "/desktop" || action == "/web" || action == "/check" ||
                     action == "/stop" || action == "/serve" || action == "/smoke") app.Execute(action);
            else return 2;
            return 0;
        }
        catch (Exception ex) {
            if (args.Length == 0 || action == "/desktop" || action == "/web") Office.Error(ex);
            return 1;
        }
    }
}
