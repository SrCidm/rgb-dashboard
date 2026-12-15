# Prints the dominant color of the primary screen as "r,g,b" ~12 times per second.
$ErrorActionPreference = 'Stop'
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Runtime.InteropServices;
using System.Threading;

public static class ScreenColor {
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] static extern int GetSystemMetrics(int index);

  public static void Run(int intervalMs) {
    SetProcessDPIAware();
    int w = GetSystemMetrics(0), h = GetSystemMetrics(1);
    using (var full = new Bitmap(w, h))
    using (var g = Graphics.FromImage(full))
    using (var small = new Bitmap(64, 36))
    using (var gs = Graphics.FromImage(small)) {
      gs.InterpolationMode = InterpolationMode.HighQualityBilinear;
      while (true) {
        double r = 0, gr = 0, b = 0, wsum = 0;
        try {
          g.CopyFromScreen(0, 0, 0, 0, new Size(w, h));
          gs.DrawImage(full, 0, 0, 64, 36);
          for (int y = 0; y < 36; y++) for (int x = 0; x < 64; x++) {
            Color c = small.GetPixel(x, y);
            int mx = Math.Max(c.R, Math.Max(c.G, c.B)), mn = Math.Min(c.R, Math.Min(c.G, c.B));
            double sat = mx == 0 ? 0 : (mx - mn) / (double)mx, val = mx / 255.0;
            // Vivid pixels dominate; dark/grey pixels barely count
            double wt = 0.02 + sat * sat * val * 3;
            r += c.R * wt; gr += c.G * wt; b += c.B * wt; wsum += wt;
          }
        } catch { }
        if (wsum > 0) {
          r /= wsum; gr /= wsum; b /= wsum;
          // Boost saturation/brightness so fans look vivid
          double mx = Math.Max(r, Math.Max(gr, b));
          if (mx > 1) { double k = Math.Min(255.0 / mx, 3.0); r *= k; gr *= k; b *= k; }
        }
        Console.Out.WriteLine(string.Format("{0},{1},{2}", (int)Math.Min(255, r), (int)Math.Min(255, gr), (int)Math.Min(255, b)));
        Console.Out.Flush();
        Thread.Sleep(intervalMs);
      }
    }
  }
}
'@
[ScreenColor]::Run(80)
