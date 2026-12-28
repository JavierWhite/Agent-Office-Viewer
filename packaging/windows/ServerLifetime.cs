using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;

// The launcher can close while the server continues running. Give the server
// the last non-inheritable reference to an unnamed job. Windows then closes
// that reference on server exit, even on a crash or a stop from a new launcher.
// No process enumeration, global name, HTTP stop endpoint or browser membership.
internal static class ServerLifetime
{
    const int ExtendedLimitInformation = 9;
    const uint KillOnJobClose = 0x00002000;

    // JOBOBJECT_EXTENDED_LIMIT_INFORMATION, including the six IO_COUNTERS.
    [StructLayout(LayoutKind.Sequential)]
    struct Limits
    {
        public long ProcessTime, JobTime;
        public uint Flags;
        public UIntPtr MinimumWorkingSet, MaximumWorkingSet;
        public uint ActiveProcessLimit;
        public UIntPtr Affinity;
        public uint Priority, SchedulingClass;
        public ulong ReadCount, WriteCount, OtherCount, ReadBytes, WriteBytes, OtherBytes;
        public UIntPtr ProcessMemory, JobMemory, PeakProcessMemory, PeakJobMemory;
    }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern SafeFileHandle CreateJobObject(IntPtr attributes, string name);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool SetInformationJobObject(SafeFileHandle job, int kind, ref Limits limits, uint size);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool AssignProcessToJobObject(SafeFileHandle job, IntPtr process);
    [DllImport("kernel32.dll")]
    static extern IntPtr GetCurrentProcess();
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool DuplicateHandle(IntPtr source, SafeFileHandle handle, IntPtr destination,
        out IntPtr copy, uint access, bool inherit, uint options);

    static IOException Failure()
    {
        return new IOException("Windows could not isolate the local server and its helpers. " +
            "The launch was cancelled. Check whether this environment permits nested Windows jobs.",
            new Win32Exception(Marshal.GetLastWin32Error()));
    }

    internal static void Attach(Process child)
    {
        using (var job = CreateJobObject(IntPtr.Zero, null)) {
            if (job.IsInvalid) throw Failure();
            var limits = new Limits { Flags = KillOnJobClose };
            if (!SetInformationJobObject(job, ExtendedLimitInformation, ref limits,
                    (uint)Marshal.SizeOf(typeof(Limits)))) throw Failure();
            if (!AssignProcessToJobObject(job, child.Handle)) throw Failure();

            // The server needs only to retain a reference. Grant no management
            // rights, and do not pass the reference to its spawned helpers.
            IntPtr copy;
            if (!DuplicateHandle(GetCurrentProcess(), job, child.Handle, out copy, 0, false, 0) ||
                copy == IntPtr.Zero) throw Failure();
            // "copy" is a handle in the server's table. Never close it here.
        }
    }
}
