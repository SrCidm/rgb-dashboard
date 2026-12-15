# Prints the peak level (0..1) of the default playback device ~30 times per second.
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Threading;

[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
class MMDeviceEnumeratorCom {}

[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator {
  [PreserveSig] int EnumAudioEndpoints(int dataFlow, int stateMask, out IntPtr devices);
  [PreserveSig] int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice device);
}

[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice {
  [PreserveSig] int Activate(ref Guid iid, int clsCtx, IntPtr activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object iface);
}

[Guid("C02216F6-8C67-4B5B-9D00-D008E73E0064"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioMeterInformation {
  [PreserveSig] int GetPeakValue(out float peak);
}

public static class AudioMeter {
  public static void Run(int intervalMs) {
    var en = (IMMDeviceEnumerator)new MMDeviceEnumeratorCom();
    IAudioMeterInformation meter = null;
    DateTime lastInit = DateTime.MinValue;
    while (true) {
      float peak = 0;
      try {
        // Re-acquire the default device every few seconds (user may switch headset/speakers)
        if (meter == null || (DateTime.Now - lastInit).TotalSeconds > 4) {
          IMMDevice dev;
          Marshal.ThrowExceptionForHR(en.GetDefaultAudioEndpoint(0 /*render*/, 1 /*multimedia*/, out dev));
          Guid iid = typeof(IAudioMeterInformation).GUID;
          object o;
          Marshal.ThrowExceptionForHR(dev.Activate(ref iid, 23, IntPtr.Zero, out o));
          meter = (IAudioMeterInformation)o;
          lastInit = DateTime.Now;
        }
        meter.GetPeakValue(out peak);
      } catch { meter = null; }
      Console.Out.WriteLine(peak.ToString("0.0000", CultureInfo.InvariantCulture));
      Console.Out.Flush();
      Thread.Sleep(intervalMs);
    }
  }
}
'@
[AudioMeter]::Run(33)
