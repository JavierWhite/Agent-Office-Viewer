// These test-only types take precedence over the imported framework types in Setup.cs.
// Do not include this file in either shipped binary.
using System;
using System.Collections.Generic;
using System.IO;
using System.Reflection;

internal static class Environment
{
    internal enum SpecialFolder { LocalApplicationData, Programs, DesktopDirectory }
    internal enum SpecialFolderOption { DoNotVerify }
    internal static string Root;
    internal static string GetFolderPath(SpecialFolder folder,
        SpecialFolderOption option = SpecialFolderOption.DoNotVerify)
    {
        return Path.Combine(Root, folder.ToString());
    }
}

internal static class Registry
{
    internal static readonly TestKey CurrentUser = new TestKey();
    internal sealed class TestKey : IDisposable
    {
        internal bool Exists;
        internal string Reject;
        internal Action BeforeReject { get; set; }
        readonly Dictionary<string,object> values = new Dictionary<string,object>();
        internal TestKey OpenSubKey(string path) { return Exists ? this : null; }
        internal TestKey CreateSubKey(string path) { Exists = true; return this; }
        internal void DeleteSubKey(string path, bool missing)
        {
            if (Reject == "Delete") throw new IOException("Simulated registry cleanup failure");
            Exists = false;
            values.Clear();
        }
        internal object GetValue(string name) { return values.ContainsKey(name) ? values[name] : null; }
        internal void SetValue(string name, object value)
        {
            if (name == Reject) {
                if (BeforeReject != null) BeforeReject();
                throw new IOException("Simulated registration failure");
            }
            values[name] = value;
        }
        public void Dispose() {}
    }
}

internal static class ShortcutChecks
{
    static string root, start, desktop, target;
    static int failures;
    static void Check(bool ok, string reason) { if (!ok) throw new Exception(reason); }
    static void Run(string name, Action check, bool existing = true)
    {
        Environment.Root = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, name);
        root = Path.Combine(Environment.Root, "Application");
        target = Path.Combine(root, Office.Launcher);
        start = Path.Combine(Environment.Root, "Programs", "Agent Office.lnk");
        desktop = Path.Combine(Environment.Root, "DesktopDirectory", "Agent Office.lnk");
        Registry.CurrentUser.DeleteSubKey("", false);
        Registry.CurrentUser.Reject = null;
        Registry.CurrentUser.BeforeReject = null;
        Directory.CreateDirectory(Environment.Root);
        if (existing) {
            Directory.CreateDirectory(Path.GetDirectoryName(start));
            Directory.CreateDirectory(Path.GetDirectoryName(desktop));
        }
        try { check(); Console.WriteLine("PASS " + name); }
        catch (Exception err) {
            failures++;
            Console.WriteLine("FAIL " + name + " " + err.GetBaseException().Message);
        }
    }

    static dynamic Link(string filename)
    {
        dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell", true));
        return shell.CreateShortcut(filename);
    }

    static object Call(string name, params object[] arguments)
    {
        return typeof(Setup).GetMethod(name, BindingFlags.NonPublic | BindingFlags.Static).Invoke(null, arguments);
    }

    static void Install(bool desktopLink) { Call("Install",root,false,desktopLink); }
    static void Remove() { Call("Uninstall",root,false); }
    static void Validate(string path)
    {
        Check(File.Exists(path), "Missing shortcut");
        var link = Link(path);
        Check((string)link.TargetPath == target && (string)link.WorkingDirectory == root &&
              String.IsNullOrEmpty((string)link.Arguments), "Unexpected link properties");
    }

#if INSTALL
    static void ExerciseLinks(string appFolder)
    {
        root = Path.GetFullPath(appFolder);
        target = Path.Combine(root, Office.Launcher);
        Office.CheckPath(target);
        Check(File.Exists(target) && File.Exists(Path.Combine(root, "runtime","node.exe")), "Trusted stage missing");
        Call("Integrate", root, true);
        var probe = new System.Net.Sockets.TcpListener(System.Net.IPAddress.Loopback,0);
        probe.Start();
        int port = ((System.Net.IPEndPoint)probe.LocalEndpoint).Port;
        probe.Stop();
        System.Environment.SetEnvironmentVariable("AGENT_OFFICE_PORT",port.ToString());
        System.Environment.SetEnvironmentVariable("TEMP",Environment.Root);
        System.Environment.SetEnvironmentVariable("TMP",Environment.Root);
        foreach (var path in new[]{start,desktop}) {
            Validate(path);
            // Use Windows shell resolution, with /smoke to avoid browser or UI access.
            var command = new System.Diagnostics.ProcessStartInfo(path,"/smoke") {
                UseShellExecute = true, WindowStyle = System.Diagnostics.ProcessWindowStyle.Hidden
            };
            using (var child = System.Diagnostics.Process.Start(command)) {
                Check(child != null && child.WaitForExit(35000) && child.ExitCode == 0, "Link smoke test failed");
            }
            Console.WriteLine("PASS " + Path.GetFileName(Path.GetDirectoryName(path)) + " link launch");
        }
        Call("RemoveIntegration",root);
        Check(!File.Exists(start) && !File.Exists(desktop), "Launched link was not cleaned up");
    }
#endif

    [STAThread]
    static int Main(string[] args)
    {
        Call("ReadManifest");
#if UNINSTALL
        // Exercise the real self-move from an application directory used as the
        // working directory, with no UI or changes to Installed Apps.
        var home = Directory.GetCurrentDirectory();
        Check(Path.GetFileName(home) == "sample" &&
              File.ReadAllText(Path.Combine(home,"package.json")) == "Test file package.json" &&
              Path.GetFullPath(Path.GetTempPath()).TrimEnd('\\') == Directory.GetParent(home).FullName,
              "This check needs its own test payload");
        try {
            string other = (Char.ToUpperInvariant(home[0]) == 'Z' ? "Y" : "Z") + @":\Temp";
            string parent = Directory.GetParent(home).FullName;
            Check((string)Call("ScratchDirectory",home,other) == parent, "Cross-volume TEMP");
            Check((string)Call("ScratchDirectory",home,home) == parent, "TEMP inside installation");
            Console.WriteLine("PASS cross-volume and nested TEMP selection");
            var registration = Registry.CurrentUser.CreateSubKey("fixture");
            registration.SetValue("UninstallString", Call("UninstallCommand",home));
            registration.Reject = "Delete";
            try { Call("Uninstall",home,false); throw new Exception("Registry failure was ignored"); }
            catch (TargetInvocationException ex) {
                Check(ex.InnerException is IOException && ex.InnerException.Message == "Simulated registry cleanup failure",
                      "Unexpected uninstall interruption");
            }
            Check(registration.Exists && File.Exists(Path.Combine(home,"Uninstall Agent Office.exe")),
                  "Registered uninstaller was unavailable for retry");
            registration.Reject = null;
            Console.WriteLine("PASS retry after registry failure");
            Call("Uninstall",home,false);
            Check(!registration.Exists && !Directory.Exists(home), "Uninstall left its entry or working directory behind");
            Console.WriteLine("PASS self-removal");
            return 0;
        } catch (Exception e) {
            Console.WriteLine("FAIL self-removal " + e.GetBaseException().Message);
            return 1;
        }
#else
        Run("standard", delegate {
            Install(true);
            Validate(start);
            Validate(desktop);
            Check((string)Registry.CurrentUser.GetValue("UninstallString") ==
                  "\"" + Path.Combine(root,"Uninstall Agent Office.exe") + "\"", "Uninstall path");
            File.WriteAllText(Path.Combine(root,"personal.txt"), "Preserve");
            Remove();
            Check(!File.Exists(start) && !File.Exists(desktop) && !Registry.CurrentUser.Exists &&
                  !File.Exists(target) && File.Exists(Path.Combine(root,"personal.txt")), "Uninstall cleanup");
        });
        Run("start-only", delegate {
            Install(false);
            Validate(start);
            Check(!File.Exists(desktop), "Desktop opt-out ignored");
            Remove();
            Check(!File.Exists(start), "Start entry remains");
        });
        Run("preexisting-desktop", delegate {
            var link = Link(desktop);
            link.TargetPath = target;
            link.Description = "My own link";
            link.Save();
            string before = Office.HashFile(desktop);
            Install(false);
            Remove();
            Check(File.Exists(desktop) && Office.HashFile(desktop) == before, "User link lost");
        });
        Run("edited-desktop", delegate {
            Install(true);
            var link = Link(desktop);
            link.Description = "My custom link";
            link.Save();
            Remove();
            Check(File.Exists(desktop) && (string)Link(desktop).Description == "My custom link", "Edited link lost");
        });
        Run("missing-directories", delegate {
            Install(true);
            Validate(start);
            Validate(desktop);
            Remove();
        }, false);
        Run("registration-failure", delegate {
            Registry.CurrentUser.Reject = "DisplayName";
            try { Install(true); throw new Exception("Failure was not reported"); }
            catch (TargetInvocationException) {}
            Check(!File.Exists(start) && !File.Exists(desktop) && !Registry.CurrentUser.Exists &&
                  !Directory.Exists(root), "Partial registration remains");
        });
        Run("registration-rollback", delegate {
            Registry.CurrentUser.Reject = "ShortcutHashDesktopDirectory";
            try { Install(true); throw new Exception("Registration was not interrupted"); }
            catch (TargetInvocationException) {}
            Check(!File.Exists(start) && !File.Exists(desktop) && !Registry.CurrentUser.Exists &&
                  !Directory.Exists(root), "Incomplete registration rollback");
        });
        Run("changed-after-publish", delegate {
            string changed = Path.Combine(root, "package.json");
            string remover = Path.Combine(root, "Uninstall Agent Office.exe");
            Registry.CurrentUser.Reject = "DisplayName";
            Registry.CurrentUser.BeforeReject = delegate {
                File.WriteAllText(changed, "User edit");
                File.WriteAllText(remover, "Replacement");
            };
            try { Install(true); throw new Exception("Registration was not interrupted"); }
            catch (TargetInvocationException ex) {
                Check(ex.InnerException is IOException && ex.InnerException.Message == "Simulated registration failure",
                      "Unexpected rollback failure");
            }
            Check(File.ReadAllText(changed) == "User edit" && File.ReadAllText(remover) == "Replacement",
                  "Rollback lost modified files");
            Check(!File.Exists(target) && !File.Exists(start) && !File.Exists(desktop) &&
                  !Registry.CurrentUser.Exists, "Rollback left unmodified package files or links");
        });
        Run("busy-launcher", delegate {
            Install(true);
            using (File.Open(target, FileMode.Open, FileAccess.Read, FileShare.None)) {
                try { Remove(); throw new Exception("Busy installation removed"); }
                catch (TargetInvocationException) {}
            }
            Check(File.Exists(start) && File.Exists(desktop) && Registry.CurrentUser.Exists &&
                  File.Exists(target), "Removal proceeded while in use");
            Remove();
        });
        Run("occupied-link", delegate {
            File.WriteAllText(start,"Unrelated shortcut");
            try { Install(true); throw new Exception("Expected conflict"); }
            catch (TargetInvocationException) {}
            Check(File.ReadAllText(start) == "Unrelated shortcut" && !Directory.Exists(root) &&
                  !Registry.CurrentUser.Exists, "Existing file changed");
        });
        Run("occupied-link-directory", delegate {
            Directory.CreateDirectory(desktop);
            try { Install(true); throw new Exception("Expected a folder conflict"); }
            catch (TargetInvocationException ex) { Check(ex.InnerException is IOException, "Unexpected conflict"); }
            Check(Directory.Exists(desktop) && !Directory.Exists(root) && !Registry.CurrentUser.Exists &&
                  !File.Exists(start), "Folder conflict changed existing content");
        });
        Run("locked-link", delegate {
            Install(true);
            using (File.Open(desktop, FileMode.Open, FileAccess.Read, FileShare.None)) {
                try { Remove(); throw new Exception("Expected a locked shortcut"); }
                catch (TargetInvocationException ex) { Check(ex.InnerException is IOException, "Unexpected link error"); }
            }
            Check(File.Exists(target) && Registry.CurrentUser.Exists && File.Exists(start) && File.Exists(desktop),
                  "A locked shortcut left a partial installation");
            Remove();
        });
        if (args.Length == 1) Run("shell-launch", delegate { ExerciseLinks(args[0]); });
        return failures;
#endif
    }
}
