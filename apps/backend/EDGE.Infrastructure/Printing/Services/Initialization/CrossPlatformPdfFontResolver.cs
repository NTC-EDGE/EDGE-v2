using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using PdfSharp.Fonts;

namespace EDGE.Infrastructure.Printing.Services.Initialization;

/// <summary>
/// Cross-platform PdfSharp 6 <see cref="IFontResolver"/> ensuring text overlays on official NTC
/// PDF templates work identically on minimal Linux Docker containers, macOS, and Windows.
///
/// Resolution order:
/// 1. Arial-metric-identical TrueType fonts (Liberation Sans on Linux, Arial on Windows) so all
///    calibrated (X, Y, Width) form coordinates match pixel-for-pixel.
/// 2. DejaVu Sans system TrueType fonts on Linux (if installed).
/// 3. App-bundled LatoFont TrueType files copied alongside the published binaries by QuestPDF
///    (<c>AppContext.BaseDirectory/LatoFont/Lato-*.ttf</c>) — zero OS font dependency.
/// </summary>
public sealed class CrossPlatformPdfFontResolver : IFontResolver
{
    public const string FaceRegular = "edge-sans-regular";
    public const string FaceBold = "edge-sans-bold";
    public const string FaceItalic = "edge-sans-italic";
    public const string FaceBoldItalic = "edge-sans-bolditalic";

    private static readonly object RegistrationLock = new();
    private static CrossPlatformPdfFontResolver? _sharedInstance;

    private readonly bool _skipWindowsSystemFonts;
    private readonly ConcurrentDictionary<string, byte[]> _fontBytesCache = new(StringComparer.OrdinalIgnoreCase);
    private readonly ConcurrentDictionary<string, string> _fontSourceCache = new(StringComparer.OrdinalIgnoreCase);

    public CrossPlatformPdfFontResolver(bool skipWindowsSystemFonts = false)
    {
        _skipWindowsSystemFonts = skipWindowsSystemFonts;
    }

    public static CrossPlatformPdfFontResolver EnsureRegistered()
    {
        lock (RegistrationLock)
        {
            if (_sharedInstance == null)
            {
                _sharedInstance = new CrossPlatformPdfFontResolver();
            }

            if (GlobalFontSettings.FontResolver == null)
            {
                try
                {
                    GlobalFontSettings.FontResolver = _sharedInstance;
                }
                catch (InvalidOperationException)
                {
                    // FontResolver was already initialized before this call.
                }
            }

            return _sharedInstance;
        }
    }

    public FontResolverInfo? ResolveTypeface(string familyName, bool isBold, bool isItalic)
    {
        var faceName = (isBold, isItalic) switch
        {
            (true, true) => FaceBoldItalic,
            (true, false) => FaceBold,
            (false, true) => FaceItalic,
            _ => FaceRegular,
        };

        return new FontResolverInfo(faceName);
    }

    public byte[]? GetFont(string faceName)
    {
        if (string.IsNullOrWhiteSpace(faceName))
        {
            faceName = FaceRegular;
        }

        if (_fontBytesCache.TryGetValue(faceName, out var cached))
        {
            return cached;
        }

        var loaded = TryLoadFace(faceName);
        if (loaded == null && !string.Equals(faceName, FaceRegular, StringComparison.OrdinalIgnoreCase))
        {
            // Fallback from BoldItalic -> Bold -> Regular, or Italic/Bold -> Regular
            if (string.Equals(faceName, FaceBoldItalic, StringComparison.OrdinalIgnoreCase))
            {
                loaded = TryLoadFace(FaceBold);
            }
            loaded ??= TryLoadFace(FaceRegular);
        }

        if (loaded != null)
        {
            _fontBytesCache[faceName] = loaded;
        }

        return loaded;
    }

    public string DescribeResolvedSource(string faceName = FaceRegular)
    {
        _ = GetFont(faceName);
        return _fontSourceCache.TryGetValue(faceName, out var source)
            ? source
            : "Unresolved";
    }

    public IReadOnlyList<string> GetAllCandidateDirectories()
    {
        var dirs = new List<string>();
        void AddIfValid(string? path)
        {
            if (!string.IsNullOrWhiteSpace(path) && !dirs.Contains(path, StringComparer.OrdinalIgnoreCase))
            {
                dirs.Add(path);
            }
        }

        AddIfValid(AppContext.BaseDirectory);
        AddIfValid(Directory.GetCurrentDirectory());
        AddIfValid(Path.GetDirectoryName(typeof(CrossPlatformPdfFontResolver).Assembly.Location));
        return dirs;
    }

    private byte[]? TryLoadFace(string faceName)
    {
        foreach (var path in GetCandidateFilePaths(faceName))
        {
            try
            {
                if (!File.Exists(path)) continue;
                var bytes = File.ReadAllBytes(path);
                if (bytes.Length > 0)
                {
                    _fontSourceCache[faceName] = path;
                    return bytes;
                }
            }
            catch
            {
                // Continue to next candidate path
            }
        }

        return null;
    }

    private IEnumerable<string> GetCandidateFilePaths(string faceName)
    {
        var normalized = faceName.ToLowerInvariant();

        // 1. Linux Arial-metric-identical Liberation Sans & DejaVu Sans
        var liberationFile = normalized switch
        {
            FaceBoldItalic => "LiberationSans-BoldItalic.ttf",
            FaceBold => "LiberationSans-Bold.ttf",
            FaceItalic => "LiberationSans-Italic.ttf",
            _ => "LiberationSans-Regular.ttf",
        };

        yield return $"/usr/share/fonts/truetype/liberation/{liberationFile}";
        yield return $"/usr/share/fonts/truetype/liberation2/{liberationFile}";
        yield return $"/usr/share/fonts/liberation-sans/{liberationFile}";
        yield return $"/usr/share/fonts/liberation/{liberationFile}";

        var dejavuFile = normalized switch
        {
            FaceBoldItalic => "DejaVuSans-BoldOblique.ttf",
            FaceBold => "DejaVuSans-Bold.ttf",
            FaceItalic => "DejaVuSans-Oblique.ttf",
            _ => "DejaVuSans.ttf",
        };

        yield return $"/usr/share/fonts/truetype/dejavu/{dejavuFile}";
        yield return $"/usr/share/fonts/dejavu/{dejavuFile}";

        // 2. Windows system Arial (skipped when explicitly testing non-Windows resolution)
        if (!_skipWindowsSystemFonts && OperatingSystem.IsWindows())
        {
            var winFontsDir = Environment.GetFolderPath(Environment.SpecialFolder.Fonts);
            if (!string.IsNullOrWhiteSpace(winFontsDir))
            {
                var arialFile = normalized switch
                {
                    FaceBoldItalic => "arialbi.ttf",
                    FaceBold => "arialbd.ttf",
                    FaceItalic => "ariali.ttf",
                    _ => "arial.ttf",
                };
                yield return Path.Combine(winFontsDir, arialFile);
            }
        }

        // 3. App-bundled LatoFont TrueType files (automatically published with QuestPDF in /app/publish/LatoFont)
        var latoFile = normalized switch
        {
            FaceBoldItalic => "Lato-BoldItalic.ttf",
            FaceBold => "Lato-Bold.ttf",
            FaceItalic => "Lato-Italic.ttf",
            _ => "Lato-Regular.ttf",
        };

        foreach (var root in GetAllCandidateDirectories())
        {
            yield return Path.Combine(root, "LatoFont", latoFile);
            yield return Path.Combine(root, "Printing", "Assets", "Fonts", liberationFile);
            yield return Path.Combine(root, "Printing", "Assets", "Fonts", latoFile);
        }
    }
}
