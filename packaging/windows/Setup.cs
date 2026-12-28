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

    static string UserFolder(Environment.SpecialFolder folder)
    {
        // GetFolderPath normally returns "" for a missing directory. Never
        // resolve a shell destination relative to the caller's working folder.
        string path = Environment.GetFolderPath(folder, Environment.SpecialFolderOption.DoNotVerify);
        if (String.IsNullOrWhiteSpace(path) || !Regex.IsMatch(path, @"^[a-zA-Z]:[\\/]"))
            throw new IOException("A local Windows user folder is unavailable: " + folder);
        Office.CheckPath(path);
        return path;
    }

    static string Home()
    {
        return Path.Combine(UserFolder(Environment.SpecialFolder.LocalApplicationData), "Programs", Office.Name);
    }

    static string Shortcut(Environment.SpecialFolder folder)
    {
        string path = Path.Combine(UserFolder(folder), Office.Name + ".lnk");
        Office.CheckPath(path);
        return path;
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
    static void Clean(string root, IEnumerable<string> names, bool verify, string removerDigest = null)
    {
        var dirs = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var name in names) {
            string file = Target(root, name);
            if (File.Exists(file)) {
                string expected = name == RemoveExe ? removerDigest : Files[name];
                if (!verify || Office.HashFile(file) == expected) File.Delete(file);
            }
            for (var dir = Path.GetDirectoryName(file); dir.Length > root.Length; dir = Path.GetDirectoryName(dir))
                dirs.Add(dir);
        }
        foreach (var dir in dirs.OrderByDescending(s => s.Length).Concat(new[]{root})) {
            Office.CheckPath(dir);
            if (Directory.Exists(dir) && !Directory.EnumerateFileSystemEntries(dir).Any()) Directory.Delete(dir, false);
        }
    }

    static void RemoveShortcut(Environment.SpecialFolder folder, string digest, bool preflight = false)
    {
        // Never remove an opted-out desktop link or a user-edited shortcut,
        // even if it still points to the very same launcher.
        if (String.IsNullOrEmpty(digest)) return;
        string path = Shortcut(folder);
        if (!File.Exists(path) || Office.HashFile(path) != digest) return;
        if (preflight) {
            // A locked link should fail before any packaged files disappear.
            using (File.Open(path, FileMode.Open, FileAccess.ReadWrite, FileShare.None)) { }
        } else File.Delete(path);
    }

    static void ShellEntries(string root, bool preflight)
    {
        using (var key = Registry.CurrentUser.OpenSubKey(Key)) {
            if (key == null || key.GetValue("UninstallString") as string != UninstallCommand(root)) return;
            foreach (var folder in new[]{Environment.SpecialFolder.Programs, Environment.SpecialFolder.DesktopDirectory})
                RemoveShortcut(folder, key.GetValue("ShortcutHash" + folder) as string, preflight);
        }
        if (!preflight) Registry.CurrentUser.DeleteSubKey(Key, false);
    }

    static void RemoveIntegration(string root) { ShellEntries(root, false); }

#if UNINSTALL
    // The running remover can only be renamed on the same volume. Do not
    // leave it in the installation if TEMP points inside it or to another disk.
    static string ScratchDirectory(string root, string temp)
    {
        string directory = Path.GetFullPath(temp).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
        if (String.Equals(Path.GetPathRoot(directory), Path.GetPathRoot(root), StringComparison.OrdinalIgnoreCase) &&
            !directory.StartsWith(root + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase) &&
            Directory.Exists(directory))
            return directory;
        return Path.GetDirectoryName(root);
    }
#endif

    static void Uninstall(string root, bool test)
    {
        if (!Directory.Exists(root)) throw new DirectoryNotFoundException("Installation folder missing.");
        if (test) {
            foreach (var item in new[]{Office.Launcher, "package.json"})
                if (Office.HashFile(Target(root, item)) != Files[item]) throw new IOException("Unrecognized test installation.");
        }
#if UNINSTALL
        string current = Application.ExecutablePath;
        if (!current.Equals(Path.Combine(root, RemoveExe), StringComparison.OrdinalIgnoreCase))
            throw new IOException("Run the installed uninstaller from its original folder.");
        // Explorer can start the remover inside this installation. Release the
        // working-directory handle before deleting any package directories.
        Directory.SetCurrentDirectory(Path.GetDirectoryName(root));
        string scratch = Path.Combine(ScratchDirectory(root, Path.GetTempPath()),
            "AgentOffice-" + Guid.NewGuid().ToString("N") + ".tmp");
        Office.CheckPath(scratch);
#endif
        // Check all paths before changing anything. Never follow a junction.
        foreach (var item in Files.Keys) Target(root, item);
        foreach (string name in new[]{Office.Launcher, "runtime/node.exe"}) {
            string binary = Target(root, name);
            if (!File.Exists(binary)) continue;
            try { using (File.Open(binary, FileMode.Open, FileAccess.ReadWrite, FileShare.None)) { } }
            catch (IOException) { throw new IOException("Stop the local server in Agent Office and close the launcher before uninstalling."); }
        }
        if (!test) ShellEntries(root, true);
        Clean(root, Files.Keys, true);
#if UNINSTALL
        // Leave the registered command available for retry if the move fails.
        File.Move(current, scratch);
        try {
            if (!test) RemoveIntegration(root);
        }
        catch {
            // A second process could lock a link after preflight, or Windows
            // could deny registry cleanup. Keep the registered command usable.
            Office.CheckPath(current);
            File.Move(scratch, current);
            throw;
        }
        if (!Directory.EnumerateFileSystemEntries(root).Any()) Directory.Delete(root, false);
#else
        if (!test) RemoveIntegration(root);
#endif
    }

#if INSTALL
    static string CreateShortcut(string root, Environment.SpecialFolder folder)
    {
        string path = Shortcut(folder);
        string dir = Path.GetDirectoryName(path);
        Directory.CreateDirectory(dir);
        Office.CheckPath(dir);
        // WScript saves over existing links. Publish the new link atomically
        // so another file appearing after the preflight check wins the race.
        string temporary = Path.Combine(dir, "Office-" + Guid.NewGuid().ToString("N") + ".lnk");
        try {
            dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell", true));
            var link = shell.CreateShortcut(temporary);
            link.TargetPath = Path.Combine(root, Office.Launcher);
            link.WorkingDirectory = root;
            link.Description = "Choose desktop or browser for Agent Office";
            link.Save();
            string digest = Office.HashFile(temporary);
            File.Move(temporary, path);
            return digest;
        }
        finally { if (File.Exists(temporary)) File.Delete(temporary); }
    }

    static void Integrate(string root, bool desktop)
    {
        // Keep rollback independent of the registry. A failed write can leave
        // the registration incomplete, including the first ownership value.
        var created = new Dictionary<Environment.SpecialFolder,string>();
        bool registered = false;
        try {
            foreach (var folder in new[]{Environment.SpecialFolder.Programs, Environment.SpecialFolder.DesktopDirectory}) {
                if (!desktop && folder == Environment.SpecialFolder.DesktopDirectory) continue;
                created.Add(folder, CreateShortcut(root, folder));
            }
            using (var existing = Registry.CurrentUser.OpenSubKey(Key))
                if (existing != null) throw new IOException("Agent Office is already registered.");
            using (var key = Registry.CurrentUser.CreateSubKey(Key)) {
                registered = true;
                key.SetValue("UninstallString", UninstallCommand(root));
                key.SetValue("DisplayName", Office.Name);
                key.SetValue("DisplayVersion", Office.Version);
                key.SetValue("DisplayIcon", Path.Combine(root, Office.Launcher));
                key.SetValue("InstallLocation", root);
                key.SetValue("NoModify", 1);
                key.SetValue("NoRepair", 1);
                foreach (var link in created) key.SetValue("ShortcutHash" + link.Key, link.Value);
            }
        }
        catch {
            try { if (registered) Registry.CurrentUser.DeleteSubKey(Key, false); }
            finally { foreach (var link in created) RemoveShortcut(link.Key, link.Value); }
            throw;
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

    // Windows can briefly lock a just-extracted directory. Do not retry an
    // occupied destination or move any content over another installation.
    static void PublishFolder(string stage, string root)
    {
        for (int retry = 0; ; retry++) {
            Office.CheckPath(stage);
            Office.CheckPath(root);
            try { Directory.Move(stage, root); return; }
            catch (Exception ex) {
                int error = ex.HResult & 0xffff;
                if (retry >= 5 || !(ex is UnauthorizedAccessException || ex is IOException) ||
                    (error != 5 && error != 32 && error != 33) ||
                    !Directory.Exists(stage) || Directory.Exists(root) || File.Exists(root)) throw;
                System.Threading.Thread.Sleep(40 << retry);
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
            foreach (var folder in new[]{Environment.SpecialFolder.Programs, Environment.SpecialFolder.DesktopDirectory}) {
                if (!desktop && folder == Environment.SpecialFolder.DesktopDirectory) continue;
                string path = Shortcut(folder);
                if (File.Exists(path) || Directory.Exists(path))
                    throw new IOException("An Agent Office shortcut location is occupied. Rename or move that item before installing.");
            }
        }
        string stage = Path.Combine(Path.GetDirectoryName(root), "Office-" + Guid.NewGuid().ToString("N"));
        Office.CheckPath(stage);
        var created = new List<string>();
        string removerDigest = null;
        Directory.CreateDirectory(stage);
        try {
            Unpack(stage, created);
            if (!test) {
                using (var input = Resource("remover"))
                using (var output = new FileStream(Target(stage, RemoveExe), FileMode.CreateNew, FileAccess.Write)) {
                    created.Add(RemoveExe);
                    removerDigest = Office.Digest(input);
                    input.Position = 0;
                    input.CopyTo(output);
                }
            }
            PublishFolder(stage, root);
        }
        catch { Clean(stage, created, false); throw; }
        if (!test) {
            try { Integrate(root, desktop); }
            catch {
                // The directory is public by this point. Only undo files
                // still matching the package, including the embedded remover.
                Clean(root, created, true, removerDigest);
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
            MessageBox.Show(Directory.Exists(root)
                ? "Agent Office was removed. Modified or personal files remain in the installation folder. Keep them safe before reinstalling."
                : "Agent Office has been removed. Settings and reports have been kept.", Office.Name);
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
