using System;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Security.Cryptography;
using System.Windows.Forms;

internal static class Office
{
    internal const string Name = "Agent Office";
    internal const string Launcher = "Agent Office.exe";
    internal static readonly string Version = Assembly.GetExecutingAssembly().GetName().Version.ToString(3);
    internal static readonly Color Paper = Color.FromArgb(25, 29, 41);
    internal static readonly Color Accent = Color.FromArgb(255, 210, 100);
    internal static readonly Color Dim = Color.FromArgb(192, 201, 220);

    internal static string Digest(Stream input)
    {
        using (var sha = SHA256.Create()) return BitConverter.ToString(sha.ComputeHash(input)).Replace("-", "");
    }

    internal static string HashFile(string file)
    {
        using (var input = File.OpenRead(file)) return Digest(input);
    }

    internal static void CheckPath(string file)
    {
        // Refuse network paths, links and junctions, including any existing ancestors.
        var path = Path.GetFullPath(file);
        if (path.StartsWith(@"\\") || path.Length < 4 || !Path.IsPathRooted(path))
            throw new IOException("Use a local application folder.");
        for (var p = path; p != null; p = Path.GetDirectoryName(p)) {
            try {
                if ((File.GetAttributes(p) & FileAttributes.ReparsePoint) != 0)
                    throw new IOException("A folder or file is a link. Please use a local folder without links.");
            }
            catch (FileNotFoundException) { }
            catch (DirectoryNotFoundException) { }
        }
    }

    internal static void Initialize()
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
    }

    internal static Form Window(string title, string heading, string description, int height)
    {
        var form = new Form {
            Text = title, ClientSize = new Size(496, height), BackColor = Paper, ForeColor = Color.White,
            Font = new Font("Segoe UI", 10), FormBorderStyle = FormBorderStyle.FixedDialog,
            StartPosition = FormStartPosition.CenterScreen, MaximizeBox = false,
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath),
            AutoScaleDimensions = new SizeF(96, 96), AutoScaleMode = AutoScaleMode.Dpi
        };
        form.Controls.Add(new PictureBox { Image = form.Icon.ToBitmap(), SizeMode = PictureBoxSizeMode.Zoom,
            Location = new Point(26, 25), Size = new Size(38, 38) });
        form.Controls.Add(new Label { Text = heading, Font = new Font("Segoe UI", 16, FontStyle.Bold),
            Location = new Point(74, 25), Size = new Size(396, 38) });
        form.Controls.Add(new Label { Text = description, ForeColor = Dim,
            Location = new Point(26, 76), Size = new Size(446, 53) });
        return form;
    }

    internal static Button Action(Form form, string label, int x, int y, int width, bool primary)
    {
        var button = new Button { Text = label, Location = new Point(x,y), Size = new Size(width, 42),
            Font = new Font("Segoe UI", 10, FontStyle.Bold), FlatStyle = FlatStyle.Flat,
            BackColor = primary ? Accent : Color.FromArgb(46, 52, 69),
            ForeColor = primary ? Paper : Color.White, Cursor = Cursors.Hand };
        button.FlatAppearance.BorderSize = 0;
        form.Controls.Add(button);
        return button;
    }

    internal static void Error(Exception ex)
    {
        MessageBox.Show(ex.Message, Name, MessageBoxButtons.OK, MessageBoxIcon.Warning);
    }
}
