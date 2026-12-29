using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;

// Draws StreamHub's app icon: the purple play button as a pane of glass, shattering.
// Run by desktop/build.mjs:   MakeIcon.exe <out.ico> [<preview.png>]
//
// Everything is drawn in a 64 x 64 design space and scaled, so each icon size is drawn
// fresh (small sizes use a simpler set of pieces that still reads at 16 pixels).

internal static class MakeIcon
{
    private static readonly int[] Sizes = { 16, 20, 24, 32, 40, 48, 64, 128, 256 };

    private static readonly Color Violet = Color.FromArgb(146, 92, 250);
    private static readonly Color Blue = Color.FromArgb(52, 126, 248);

    private sealed class Shard
    {
        public PointF[] Points;
        public float Dx, Dy;   // how far it has flown
        public float Turn;     // degrees it has spun
        public float Light;    // how much light this facet catches (1 = neutral)

        public Shard(float dx, float dy, float turn, float light, params float[] xy)
        {
            Dx = dx; Dy = dy; Turn = turn; Light = light;
            Points = new PointF[xy.Length / 2];
            for (int i = 0; i < Points.Length; i++) Points[i] = new PointF(xy[i * 2], xy[i * 2 + 1]);
        }
    }

    private static int Main(string[] args)
    {
        if (args.Length < 1)
        {
            Console.Error.WriteLine("usage: MakeIcon <out.ico> [<preview.png>]");
            return 2;
        }

        List<byte[]> images = new List<byte[]>();
        foreach (int size in Sizes)
        {
            using (Bitmap bitmap = Draw(size))
            {
                images.Add(size >= 256 ? Png(bitmap) : Dib(bitmap));
            }
        }
        WriteIco(args[0], images);

        if (args.Length > 1) WritePreview(args[1]);
        return 0;
    }

    // ------------------------------------------------------------------ drawing

    private static Bitmap Draw(int size)
    {
        Bitmap bitmap = new Bitmap(size, size, PixelFormat.Format32bppArgb);
        using (Graphics g = Graphics.FromImage(bitmap))
        {
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.PixelOffsetMode = PixelOffsetMode.HighQuality;
            g.CompositingQuality = CompositingQuality.HighQuality;
            g.Clear(Color.Transparent);
            g.ScaleTransform(size / 64f, size / 64f);

            bool detailed = size >= 40;
            DrawBackdrop(g);
            if (detailed) DrawCracks(g);

            float gap = detailed ? 0.93f : 0.88f;
            float edge = detailed ? 0.5f : 0.9f;
            foreach (Shard shard in detailed ? DetailedShards() : SimpleShards())
            {
                DrawShard(g, shard, gap, edge, 190);
            }
            foreach (Shard chip in Chips(detailed))
            {
                DrawShard(g, chip, 1f, edge * 0.6f, 120);
            }
            if (detailed)
            {
                DrawGlint(g, 20.5f, 17.5f, 5.2f);
                DrawGlint(g, 47.5f, 26.5f, 3.4f);
            }
        }
        return bitmap;
    }

    /// <summary>A dark rounded tile with a violet glow where the glass breaks.</summary>
    private static void DrawBackdrop(Graphics g)
    {
        using (GraphicsPath tile = RoundedSquare(0, 0, 64, 14))
        {
            using (LinearGradientBrush night = new LinearGradientBrush(
                new PointF(0, 0), new PointF(0, 64), Color.FromArgb(22, 17, 48), Color.FromArgb(6, 6, 14)))
            {
                g.FillPath(night, tile);
            }

            using (GraphicsPath halo = new GraphicsPath())
            {
                halo.AddEllipse(-2, -2, 68, 68);
                using (PathGradientBrush glow = new PathGradientBrush(halo))
                {
                    glow.CenterPoint = new PointF(31, 31);
                    glow.CenterColor = Color.FromArgb(96, 124, 80, 240);
                    glow.SurroundColors = new[] { Color.FromArgb(0, 140, 92, 246) };
                    glow.FocusScales = new PointF(0.05f, 0.05f);
                    Region old = g.Clip;
                    g.SetClip(tile);
                    g.FillPath(glow, halo);
                    g.Clip = old;
                }
            }

            using (Pen rim = new Pen(Color.FromArgb(60, 186, 160, 255), 0.8f))
            {
                g.DrawPath(rim, tile);
            }
        }
    }

    /// <summary>Hairline cracks racing out from the point of impact.</summary>
    private static void DrawCracks(Graphics g)
    {
        float[] rays =
        {
            30, 31, 9, 6,    30, 31, 5, 30,    30, 31, 10, 58,
            30, 31, 34, 60,  30, 31, 40, 5,    30, 31, 59, 52,
        };
        using (Pen crack = new Pen(Color.FromArgb(46, 214, 200, 255), 0.35f))
        {
            crack.StartCap = LineCap.Round;
            crack.EndCap = LineCap.Round;
            for (int i = 0; i < rays.Length; i += 4)
            {
                g.DrawLine(crack, rays[i], rays[i + 1], rays[i + 2], rays[i + 3]);
            }
        }
    }

    // The play triangle is A(16,12) B(16,52) C(48,32), struck at P(30,31). Each piece is
    // P plus a stretch of the outline; pieces nearer the tip have flown further.
    private static Shard[] DetailedShards()
    {
        return new[]
        {
            new Shard(-0.8f, -1.5f, -3, 1.10f,  30, 31,  16, 12,     28.16f, 19.6f),
            new Shard( 1.5f, -2.7f,  6, 0.86f,  30, 31,  28.16f, 19.6f,  38.4f, 26),
            new Shard( 5.4f, -2.6f, 15, 1.22f,  30, 31,  38.4f, 26,  48, 32),
            new Shard( 5.8f,  2.4f, -12, 0.94f, 30, 31,  48, 32,     37.12f, 38.8f),
            new Shard( 1.7f,  3.0f, -6, 0.80f,  30, 31,  37.12f, 38.8f,  26.24f, 45.6f),
            new Shard(-0.6f,  1.9f,  3, 1.04f,  30, 31,  26.24f, 45.6f,  16, 52),
            new Shard(-1.7f,  0.9f, -2, 0.88f,  30, 31,  16, 52,     16, 38.8f),
            new Shard(-2.0f,  0.0f,  1, 1.16f,  30, 31,  16, 38.8f,  16, 25.6f),
            new Shard(-1.6f, -1.0f,  2, 0.96f,  30, 31,  16, 25.6f,  16, 12),
        };
    }

    private static Shard[] SimpleShards()
    {
        return new[]
        {
            new Shard(-0.9f, -1.0f, 0, 1.08f,   15, 11,  30, 20.4f,  29, 31,  15, 30),
            new Shard(-0.9f,  1.0f, 0, 0.90f,   15, 33,  29, 31,  30, 43.6f,  15, 53),
            new Shard( 2.4f, -2.6f, 7, 1.20f,   30, 20.4f,  40.5f, 26.8f,  29, 31),
            new Shard( 2.4f,  2.8f, -7, 0.84f,  29, 31,  40.5f, 37.2f,  30, 43.6f),
            new Shard( 6.4f,  0.0f, 11, 1.02f,  40.5f, 26.8f,  49, 32,  40.5f, 37.2f,  33, 32),
        };
    }

    /// <summary>Loose slivers thrown clear of the button.</summary>
    private static List<Shard> Chips(bool detailed)
    {
        float[] chips = detailed
            ? new[]
            {
                55.5f, 21.5f, 2.7f, 20,    58.6f, 31.5f, 1.9f, 75,   56.2f, 42.0f, 2.4f, 140,
                51.0f, 14.5f, 1.7f, 200,   60.6f, 25.5f, 1.1f, 10,   52.0f, 49.0f, 1.5f, 300,
                60.2f, 37.5f, 1.0f, 50,    46.5f, 9.5f, 1.0f, 100,
            }
            : new[] { 57.0f, 21.0f, 2.6f, 20,   58.0f, 43.0f, 2.2f, 140,   52.5f, 13.0f, 1.7f, 200 };

        List<Shard> list = new List<Shard>();
        for (int i = 0; i < chips.Length; i += 4)
        {
            float x = chips[i], y = chips[i + 1], r = chips[i + 2];
            double a = chips[i + 3] * Math.PI / 180;
            float[] xy = new float[6];
            for (int k = 0; k < 3; k++)
            {
                // An uneven triangle around (x, y).
                double angle = a + k * 2.2;
                double reach = r * (k == 1 ? 0.65 : 1.0);
                xy[k * 2] = x + (float)(Math.Cos(angle) * reach);
                xy[k * 2 + 1] = y + (float)(Math.Sin(angle) * reach);
            }
            list.Add(new Shard(0, 0, 0, i % 8 == 0 ? 1.2f : 0.95f, xy));
        }
        return list;
    }

    /// <summary>A four-point sparkle where the light catches an edge.</summary>
    private static void DrawGlint(Graphics g, float x, float y, float reach)
    {
        float waist = reach * 0.14f;
        PointF[] star =
        {
            new PointF(x, y - reach), new PointF(x + waist, y - waist), new PointF(x + reach, y), new PointF(x + waist, y + waist),
            new PointF(x, y + reach), new PointF(x - waist, y + waist), new PointF(x - reach, y), new PointF(x - waist, y - waist),
        };
        using (SolidBrush light = new SolidBrush(Color.FromArgb(235, 255, 255, 255)))
        {
            g.FillPolygon(light, star);
        }
    }

    private static void DrawShard(Graphics g, Shard shard, float shrink, float edgeWidth, int edgeAlpha)
    {
        PointF centre = Centroid(shard.Points);
        double turn = shard.Turn * Math.PI / 180;
        float cos = (float)Math.Cos(turn), sin = (float)Math.Sin(turn);

        PointF[] points = new PointF[shard.Points.Length];
        for (int i = 0; i < points.Length; i++)
        {
            float x = (shard.Points[i].X - centre.X) * shrink;
            float y = (shard.Points[i].Y - centre.Y) * shrink;
            points[i] = new PointF(
                centre.X + x * cos - y * sin + shard.Dx,
                centre.Y + x * sin + y * cos + shard.Dy);
        }

        // Violet at the top left of the icon running to blue at the bottom right.
        PointF moved = Centroid(points);
        float along = Clamp((moved.X - 14) / 46f * 0.5f + (moved.Y - 10) / 44f * 0.5f);
        Color glass = Shade(Mix(Violet, Blue, along), shard.Light);

        RectangleF box = Bounds(points);
        using (LinearGradientBrush fill = new LinearGradientBrush(
            new PointF(box.Left - 0.5f, box.Top - 0.5f), new PointF(box.Right + 0.5f, box.Bottom + 0.5f),
            Color.FromArgb(246, Mix(glass, Color.White, 0.20f)), Color.FromArgb(230, Mix(glass, Color.FromArgb(24, 16, 84), 0.32f))))
        {
            g.FillPolygon(fill, points);
        }
        using (Pen rim = new Pen(Color.FromArgb(edgeAlpha, 236, 228, 255), edgeWidth))
        {
            rim.LineJoin = LineJoin.Round;
            g.DrawPolygon(rim, points);
        }
    }

    private static GraphicsPath RoundedSquare(float x, float y, float size, float radius)
    {
        float d = radius * 2;
        GraphicsPath path = new GraphicsPath();
        path.AddArc(x, y, d, d, 180, 90);
        path.AddArc(x + size - d, y, d, d, 270, 90);
        path.AddArc(x + size - d, y + size - d, d, d, 0, 90);
        path.AddArc(x, y + size - d, d, d, 90, 90);
        path.CloseFigure();
        return path;
    }

    private static PointF Centroid(PointF[] points)
    {
        float x = 0, y = 0;
        foreach (PointF p in points) { x += p.X; y += p.Y; }
        return new PointF(x / points.Length, y / points.Length);
    }

    private static RectangleF Bounds(PointF[] points)
    {
        float left = float.MaxValue, top = float.MaxValue, right = float.MinValue, bottom = float.MinValue;
        foreach (PointF p in points)
        {
            left = Math.Min(left, p.X); top = Math.Min(top, p.Y);
            right = Math.Max(right, p.X); bottom = Math.Max(bottom, p.Y);
        }
        return RectangleF.FromLTRB(left, top, right, bottom);
    }

    private static float Clamp(float value)
    {
        return Math.Max(0f, Math.Min(1f, value));
    }

    private static Color Mix(Color a, Color b, float t)
    {
        return Color.FromArgb(
            (int)Math.Round(a.R + (b.R - a.R) * t),
            (int)Math.Round(a.G + (b.G - a.G) * t),
            (int)Math.Round(a.B + (b.B - a.B) * t));
    }

    private static Color Shade(Color c, float light)
    {
        return light >= 1f ? Mix(c, Color.White, light - 1f) : Mix(c, Color.FromArgb(20, 14, 60), (1f - light) * 1.4f);
    }

    // ------------------------------------------------------------------ files

    private static byte[] Png(Bitmap bitmap)
    {
        using (MemoryStream stream = new MemoryStream())
        {
            bitmap.Save(stream, ImageFormat.Png);
            return stream.ToArray();
        }
    }

    /// <summary>The classic icon image format: a bottom-up 32-bit bitmap followed by an (empty) mask.</summary>
    private static byte[] Dib(Bitmap bitmap)
    {
        int size = bitmap.Width;
        int maskStride = ((size + 31) / 32) * 4;
        BitmapData data = bitmap.LockBits(new Rectangle(0, 0, size, size), ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
        try
        {
            using (MemoryStream stream = new MemoryStream())
            using (BinaryWriter writer = new BinaryWriter(stream))
            {
                writer.Write(40);                 // header size
                writer.Write(size);               // width
                writer.Write(size * 2);           // height: image + mask
                writer.Write((short)1);           // planes
                writer.Write((short)32);          // bits per pixel
                writer.Write(0);                  // no compression
                writer.Write(size * size * 4 + maskStride * size);
                writer.Write(0); writer.Write(0); writer.Write(0); writer.Write(0);

                byte[] row = new byte[size * 4];
                for (int y = size - 1; y >= 0; y--)
                {
                    Marshal.Copy(new IntPtr(data.Scan0.ToInt64() + (long)y * data.Stride), row, 0, row.Length);
                    writer.Write(row);
                }
                writer.Write(new byte[maskStride * size]);
                writer.Flush();
                return stream.ToArray();
            }
        }
        finally
        {
            bitmap.UnlockBits(data);
        }
    }

    private static void WriteIco(string path, List<byte[]> images)
    {
        using (FileStream stream = File.Create(path))
        using (BinaryWriter writer = new BinaryWriter(stream))
        {
            writer.Write((short)0);
            writer.Write((short)1);
            writer.Write((short)images.Count);

            int offset = 6 + 16 * images.Count;
            for (int i = 0; i < images.Count; i++)
            {
                int size = Sizes[i];
                writer.Write((byte)(size >= 256 ? 0 : size));
                writer.Write((byte)(size >= 256 ? 0 : size));
                writer.Write((byte)0);
                writer.Write((byte)0);
                writer.Write((short)1);
                writer.Write((short)32);
                writer.Write(images[i].Length);
                writer.Write(offset);
                offset += images[i].Length;
            }
            foreach (byte[] image in images) writer.Write(image);
        }
    }

    /// <summary>One picture showing the icon large and at the small sizes Windows uses, to check by eye.</summary>
    private static void WritePreview(string path)
    {
        int[] small = { 64, 48, 32, 24, 16 };
        using (Bitmap sheet = new Bitmap(256 + 24 + 64 + 24, 256 + 32, PixelFormat.Format32bppArgb))
        using (Graphics g = Graphics.FromImage(sheet))
        {
            g.Clear(Color.FromArgb(32, 32, 36));
            using (Bitmap large = Draw(256)) g.DrawImageUnscaled(large, 16, 16);
            int y = 16;
            foreach (int size in small)
            {
                using (Bitmap icon = Draw(size)) g.DrawImageUnscaled(icon, 256 + 40, y);
                y += size + 12;
            }
            sheet.Save(path, ImageFormat.Png);
        }
    }
}
