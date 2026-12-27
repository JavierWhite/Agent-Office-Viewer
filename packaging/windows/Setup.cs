using Microsoft.Win32;
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Text;
using System.Text.RegularExpressions;
using System.Windows.Forms;

internal static class Setup
{
    const string Key = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\AgentOffice";
    const string RemoveExe = "Uninstall Agent Office.exe";
    static readonly Dictionary<string,string> Files = new Dictionary<string,string>(StringComparer.OrdinalIgnoreCase);
    static string ArchiveHash;

    static Stream Resource(string name)
    {
        return Assembly.GetExecutingAssembly().GetManifestResourceStream(name);
    }

    static string Home()
    {
        return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", Office.Name);
    }

    static string Shortcut(Environment.SpecialFolder folder)
    {
        return Path.Combine(Environment.GetFolderPath(folder), Office.Name + ".lnk");
    }

    static string UninstallCommand(string root)
    {
        return "\"" + Path.Combine(root, RemoveExe) + "\"";
    }

    static void ReadManifest()
    {
        using (var reader = new StreamReader(Resource("hashes"))) {
            ArchiveHash = reader.ReadLine();
            string line;
            while ((line = reader.ReadLine()) != null) {
                if (!Regex.IsMatch(line, @"\A[A-F0-9]{64} [\w. /()+@-]+\z"))
                    throw new InvalidDataException("Invalid archive entry.");
                var file = line.Substring(65);
                foreach (var segment in file.Split('/')) {
                    if (String.IsNullOrWhiteSpace(segment) || segment.EndsWith(".") || segment.EndsWith(" ") ||
                        Regex.IsMatch(segment, @"^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)", RegexOptions.IgnoreCase))
                        throw new InvalidDataException("Invalid archive location.");
                }
                if (file.Equals(RemoveExe, StringComparison.OrdinalIgnoreCase))
                    throw new InvalidDataException("Unexpected uninstaller.");
                Files.Add(file, line.Substring(0,64));
            }
        }
        foreach (var item in new[]{Office.Launcher, "server/start.ts", "runtime/node.exe", "dist/index.html", "package.json", "LICENSE"})
            if (!Files.ContainsKey(item)) throw new InvalidDataException("Incomplete package.");
    }

    static string Target(string root, string relative)
    {
        string file = Path.GetFullPath(Path.Combine(root, relative.Replace('/', '\\')));
        if (!file.StartsWith(root + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
            throw new InvalidDataException("Invalid file location.");
        Office.CheckPath(file);
        return file;
    }

    // No recursive deletion. Keep user files, modified components and nonempty folders.
    static void Clean(string root, IEnumerable<string> names, bool verify)
    {
        var dirs = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var name in names) {
            string file = Target(root, name);
            if (File.Exists(file) && (!verify || Office.HashFile(file) == Files[name])) File.Delete(file);
            for (var dir = Path.GetDirectoryName(file); dir.Length > root.Length; dir = Path.GetDirectoryName(dir))
                dirs.Add(dir);
        }
        foreach (var dir in dirs.OrderByDescending(s => s.Length).Concat(new[]{root})) {
            Office.CheckPath(dir);
            if (Directory.Exists(dir) && !Directory.EnumerateFileSystemEntries(dir).Any()) Directory.Delete(dir, false);
        }
    }

    static dynamic Shell()
    {
        return Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell", true));
    }

    static void RemoveIntegration(string root)
    {
        foreach (var folder in new[]{Environment.SpecialFolder.Programs, Environment.SpecialFolder.DesktopDirectory}) {
            string path = Shortcut(folder);
            if (!File.Exists(path)) continue;
            var link = Shell().CreateShortcut(path);
            if (String.Equals((string)link.TargetPath, Path.Combine(root, Office.Launcher), StringComparison.OrdinalIgnoreCase)
                && String.IsNullOrEmpty((string)link.Arguments)) File.Delete(path);
        }
        bool ours;
        using (var key = Registry.CurrentUser.OpenSubKey(Key))
            ours = key != null && (string)key.GetValue("UninstallString") == UninstallCommand(root);
        if (ours) Registry.CurrentUser.DeleteSubKey(Key, false);
    }

    static void Uninstall(string root, bool test)
    {
        if (!Directory.Exists(root)) throw new DirectoryNotFoundException("Installation folder missing.");
        if (test) {
            foreach (var item in new[]{Office.Launcher, "package.json"})
                if (Office.HashFile(Target(root, item)) != Files[item]) throw new IOException("Unrecognized test installation.");
        }
        // Check all paths before changing anything. Never follow a junction.
        foreach (var item in Files.Keys) Target(root, item);
        foreach (string name in new[]{Office.Launcher, "runtime/node.exe"}) {
            string binary = Target(root, name);
            if (!File.Exists(binary)) continue;
            try { using (File.Open(binary, FileMode.Open, FileAccess.ReadWrite, FileShare.None)) { } }
            catch (IOException) { throw new IOException("Stop the local server in Agent Office and close the launcher before uninstalling."); }
        }
        Clean(root, Files.Keys, true);
        if (!test) RemoveIntegration(root);
#if UNINSTALL
        // Windows cannot delete the currently running executable. Move only
        // this uninstaller to user temporary storage, never an application folder.
        string current = Application.ExecutablePath;
        if (!current.Equals(Path.Combine(root, RemoveExe), StringComparison.OrdinalIgnoreCase))
            throw new IOException("Run the installed uninstaller from its original folder.");
        string scratch = Path.Combine(Path.GetTempPath(), "AgentOffice-" + Guid.NewGuid().ToString("N") + ".tmp");
        if (String.Equals(Path.GetPathRoot(scratch), Path.GetPathRoot(root), StringComparison.OrdinalIgnoreCase)) {
            Office.CheckPath(scratch);
            File.Move(current, scratch);
            if (!Directory.EnumerateFileSystemEntries(root).Any()) Directory.Delete(root, false);
        }
#endif
    }

#if INSTALL
    static void Integrate(string root, bool desktop)
    {
        using (var key = Registry.CurrentUser.CreateSubKey(Key)) {
            key.SetValue("UninstallString", UninstallCommand(root));
            key.SetValue("DisplayName", Office.Name);
            key.SetValue("DisplayVersion", Office.Version);
            key.SetValue("DisplayIcon", Path.Combine(root, Office.Launcher));
            key.SetValue("InstallLocation", root);
            key.SetValue("NoModify", 1);
            key.SetValue("NoRepair", 1);
        }
        var shell = Shell();
        foreach (var folder in new[]{Environment.SpecialFolder.Programs, Environment.SpecialFolder.DesktopDirectory}) {
            if (!desktop && folder == Environment.SpecialFolder.DesktopDirectory) continue;
            string path = Shortcut(folder);
            if (File.Exists(path)) throw new IOException("A shortcut already exists at " + path);
            var link = shell.CreateShortcut(path);
            link.TargetPath = Path.Combine(root, Office.Launcher);
            link.WorkingDirectory = root;
            link.Description = "Choose desktop or browser for Agent Office";
            link.Save();
        }
    }

    static void Unpack(string stage, List<string> created)
    {
        using (var stream = Resource("payload")) {
            if (Office.Digest(stream) != ArchiveHash) throw new InvalidDataException("Archive integrity check failed.");
            stream.Position = 0;
            using (var archive = new ZipArchive(stream, ZipArchiveMode.Read)) {
                var remaining = new HashSet<string>(Files.Keys, StringComparer.OrdinalIgnoreCase);
                long total = 0;
                foreach (var item in archive.Entries) {
                    if ((item.ExternalAttributes >> 16 & 0xf000) == 0xa000 ||
                        (item.ExternalAttributes & (int)FileAttributes.ReparsePoint) != 0)
                        throw new InvalidDataException("Links are not permitted in this package.");
                    if (item.FullName.EndsWith("/") && item.Length == 0) continue;
                    if (!remaining.Remove(item.FullName) || item.Length > 256L * 1024 * 1024 ||
                        (total += item.Length) > 512L * 1024 * 1024)
                        throw new InvalidDataException("Unexpected or oversized package entry.");
                    string expected = Files[item.FullName];
                    using (var source = item.Open()) {
                        if (stage == null) {
                            if (Office.Digest(source) != expected) throw new InvalidDataException("Unexpected file hash.");
                            continue;
                        }
                        var destination = Target(stage, item.FullName);
                        Directory.CreateDirectory(Path.GetDirectoryName(destination));
                        Office.CheckPath(destination);
                        using (var output = new FileStream(destination, FileMode.CreateNew, FileAccess.Write)) {
                            created.Add(item.FullName);
                            source.CopyTo(output);
                        }
                        if (Office.HashFile(destination) != expected) throw new InvalidDataException("File verification failed.");
                    }
                }
                if (remaining.Count != 0) throw new InvalidDataException("Missing package entry.");
            }
        }
    }

    static void Install(string root, bool test, bool desktop)
    {
        if (File.Exists(root) || Directory.Exists(root))
            throw new IOException("The destination already exists. Uninstall any earlier version and preserve personal files before reinstalling.");
        if (!test) {
            using (var key = Registry.CurrentUser.OpenSubKey(Key))
                if (key != null) throw new IOException("Please uninstall the existing Agent Office installation first.");
            if (File.Exists(Shortcut(Environment.SpecialFolder.Programs)) ||
                (desktop && File.Exists(Shortcut(Environment.SpecialFolder.DesktopDirectory))))
                throw new IOException("An Agent Office shortcut already exists. Rename or move it before installing.");
        }
        string stage = Path.Combine(Path.GetDirectoryName(root), "Office-" + Guid.NewGuid().ToString("N"));
        Office.CheckPath(stage);
        var created = new List<string>();
        Directory.CreateDirectory(stage);
        try {
            Unpack(stage, created);
            if (!test) {
                using (var input = Resource("remover"))
                using (var output = new FileStream(Target(stage, RemoveExe), FileMode.CreateNew, FileAccess.Write)) {
                    created.Add(RemoveExe);
                    input.CopyTo(output);
                }
            }
            Directory.Move(stage, root);
        }
        catch { Clean(stage, created, false); throw; }
        if (!test) {
            try { Integrate(root, desktop); }
            catch {
                RemoveIntegration(root);
                Clean(root, created, false);
                throw;
            }
        }
    }

    static int Prompt(string root)
    {
        using (var form = Office.Window("Agent Office Setup", "Install Agent Office",
            "Version " + Office.Version + " for your Windows account. Includes the local server, desktop and browser launcher.", 336)) {
            form.Controls.Add(new TextBox { ReadOnly = true, Text = root, Location = new Point(26, 136), Width = 444,
                BackColor = Office.Paper, ForeColor = Office.Dim, BorderStyle = BorderStyle.FixedSingle });
            var desktop = new CheckBox { Text = "Create a desktop shortcut", Checked = true, AutoSize = true, Location = new Point(26, 176) };
            form.Controls.Add(desktop);
            var action = Office.Action(form, "Install", 26, 270, 210, true);
            var cancel = Office.Action(form, "Cancel", 250, 270, 220, false);
            var info = new Label { Location = new Point(26, 211), Size = new Size(444, 53), ForeColor = Office.Dim,
                Text = "Also adds a Start menu shortcut. Nothing opens at sign-in. Your existing project files stay in place." };
            form.Controls.Add(info);
            form.AcceptButton = action;
            form.CancelButton = cancel;
            bool busy = false, done = false;
            form.FormClosing += (s, e) => { e.Cancel = busy; };
            cancel.Click += delegate { form.Close(); };
            action.Click += async delegate {
                if (done) {
                    try { Process.Start(new ProcessStartInfo(Path.Combine(root, Office.Launcher)) { WorkingDirectory = root, UseShellExecute = false }); form.Close(); }
                    catch (Exception ex) { Office.Error(ex); }
                    return;
                }
                if (busy) return;
                busy = true;
                action.Enabled = cancel.Enabled = desktop.Enabled = false;
                info.Text = "Checking and installing the bundled files...";
                try {
                    bool makeShortcut = desktop.Checked;
                    await System.Threading.Tasks.Task.Run(() => Install(root, false, makeShortcut));
                    done = true;
                    info.Text = "Installed. Open Agent Office now or use the Start menu later.";
                    action.Text = "Open Agent Office";
                    cancel.Text = "Finish";
                }
                catch (Exception ex) { info.Text = "Installation could not complete."; desktop.Enabled = true; Office.Error(ex); }
                finally { action.Enabled = cancel.Enabled = true; busy = false; }
            };
            Application.Run(form);
            return done ? 0 : 2;
        }
    }
#endif

    [STAThread]
    public static int Main(string[] args)
    {
        try {
            ReadManifest();
#if INSTALL
            if (args.Length == 1 && args[0] == "/verify") { Unpack(null, null); return 0; }
            if (args.Length == 2) {
                string target = Path.GetFullPath(args[1]).TrimEnd('\\');
                if (!String.Equals(target, args[1].TrimEnd('\\'), StringComparison.OrdinalIgnoreCase)) return 2;
                Office.CheckPath(target);
                // A test removal may only undo a successful sandbox install
                // of this exact package. Never remove an ordinary portable copy.
                var id = Office.Digest(new MemoryStream(Encoding.UTF8.GetBytes(target.ToUpperInvariant() + "|" + ArchiveHash)));
                string proof = Path.Combine(Path.GetTempPath(), "AgentOffice-test-" + id + ".txt");
                Office.CheckPath(proof);
                if (args[0] == "/test-install") {
                    if (File.Exists(proof)) return 2;
                    Install(target, true, false);
                    using (var file = new FileStream(proof, FileMode.CreateNew, FileAccess.Write))
                    using (var writer = new StreamWriter(file)) writer.Write(id);
                }
                else if (args[0] == "/test-uninstall") {
                    if (!File.Exists(proof) || File.ReadAllText(proof) != id) return 2;
                    Uninstall(target, true);
                    File.Delete(proof);
                }
                else return 2;
                return 0;
            }
#endif
            if (args.Length != 0) return 2;
            Office.Initialize();
            string root = Home();
            Office.CheckPath(root);
#if UNINSTALL
            if (!Application.ExecutablePath.Equals(Path.Combine(root, RemoveExe), StringComparison.OrdinalIgnoreCase)) return 2;
            if (MessageBox.Show("Remove Agent Office and its shortcuts? Settings, reports and personal files stay on this computer.",
                "Uninstall Agent Office", MessageBoxButtons.YesNo, MessageBoxIcon.Question, MessageBoxDefaultButton.Button2) != DialogResult.Yes) return 2;
            Uninstall(root, false);
            MessageBox.Show("Agent Office has been removed. Settings and reports have been kept.", Office.Name);
            return 0;
#else
            return Prompt(root);
#endif
        }
        catch (Exception ex) {
            if (args.Length == 0) Office.Error(ex);
            return 1;
        }
    }
}
