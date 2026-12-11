using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Threading;
using System.Threading.Tasks;
using EDGE.Application.Common.Interfaces;
using EDGE.Domain.Entities;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using SkiaSharp;

namespace EDGE.Infrastructure.Printing.Services;

public sealed class ReportLogoProvider : IReportLogoProvider
{
    private const string CacheKey = "EDGE:ReportLogoBundle:v1";
    private const string LocalKeyPrefix = "local:";
    private const string DefaultVersion = "default";
    private const int MaxImageDimensionPx = 4096;
    private static readonly TimeSpan CacheDuration = TimeSpan.FromMinutes(15);

    private readonly IServiceScopeFactory _scopeFactory;
    private readonly IMemoryCache _memoryCache;
    private readonly ILogger<ReportLogoProvider> _logger;
    private readonly string _localFallbackDirectory;
    private readonly SemaphoreSlim _loadLock = new(1, 1);

    private static readonly Lazy<byte[]> BundledLeftSealBytes = new(() => LoadBundledLogoBytes("ph-seal.png"));
    private static readonly Lazy<byte[]> BundledAgencySealBytes = new(() => LoadBundledLogoBytes("ntc-Logo.png", "ntc-logo.png"));

    public ReportLogoProvider(
        IServiceScopeFactory scopeFactory,
        IMemoryCache memoryCache,
        ILogger<ReportLogoProvider> logger,
        string? localFallbackDirectory = null)
    {
        _scopeFactory = scopeFactory;
        _memoryCache = memoryCache;
        _logger = logger;
        _localFallbackDirectory = string.IsNullOrWhiteSpace(localFallbackDirectory)
            ? Path.Combine(AppContext.BaseDirectory, "AppData", "report-logos")
            : localFallbackDirectory;
    }

    public ReportLogoBundle GetLogos()
    {
        if (_memoryCache.TryGetValue<ReportLogoBundle>(CacheKey, out var cached) && cached != null)
        {
            return cached;
        }

        try
        {
            return Task.Run(() => GetLogosAsync(CancellationToken.None)).GetAwaiter().GetResult();
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Failed to synchronously load configured report logos. Falling back to bundled default seals.");
            return BuildDefaultBundle(applyToEmails: true);
        }
    }

    public async Task<ReportLogoBundle> GetLogosAsync(CancellationToken cancellationToken = default)
    {
        if (_memoryCache.TryGetValue<ReportLogoBundle>(CacheKey, out var cached) && cached != null)
        {
            return cached;
        }

        await _loadLock.WaitAsync(cancellationToken);
        try
        {
            if (_memoryCache.TryGetValue<ReportLogoBundle>(CacheKey, out cached) && cached != null)
            {
                return cached;
            }

            using var scope = _scopeFactory.CreateScope();
            var configRepo = scope.ServiceProvider.GetRequiredService<ISystemConfigRepository>();
            var configs = await configRepo.GetByCategoryAsync(ReportLogoConfigKeys.Category, cancellationToken);
            var storageService = TryResolveStorageService(scope.ServiceProvider);

            var leftAsset = await ResolveSlotAssetAsync(ReportLogoSlot.LeftSeal, configs, storageService, cancellationToken);
            var agencyAsset = await ResolveSlotAssetAsync(ReportLogoSlot.AgencySeal, configs, storageService, cancellationToken);

            var applyToEmailsConfig = configs.FirstOrDefault(c =>
                string.Equals(c.Key, ReportLogoConfigKeys.ApplyToEmails, StringComparison.OrdinalIgnoreCase));
            var applyToEmails = applyToEmailsConfig == null ||
                !bool.TryParse(applyToEmailsConfig.Value, out var parsedApply) ||
                parsedApply;

            var bundle = new ReportLogoBundle(leftAsset, agencyAsset, applyToEmails);
            _memoryCache.Set(CacheKey, bundle, CacheDuration);
            return bundle;
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Failed to load report branding configuration from database/storage. Using bundled default seals.");
            return BuildDefaultBundle(applyToEmails: true);
        }
        finally
        {
            _loadLock.Release();
        }
    }

    public async Task<ReportLogoAsset> GetLogoAssetAsync(ReportLogoSlot slot, CancellationToken cancellationToken = default)
    {
        var bundle = await GetLogosAsync(cancellationToken);
        return slot == ReportLogoSlot.LeftSeal ? bundle.LeftSeal : bundle.AgencySeal;
    }

    public async Task<ReportLogosConfigurationDto> GetConfigurationAsync(CancellationToken cancellationToken = default)
    {
        var bundle = await GetLogosAsync(cancellationToken);
        var logos = new List<ReportLogoMetadataDto>
        {
            ToMetadataDto(bundle.LeftSeal),
            ToMetadataDto(bundle.AgencySeal)
        };

        return new ReportLogosConfigurationDto(logos, bundle.ApplyToEmails);
    }

    public async Task<ReportLogoMetadataDto> SaveCustomLogoAsync(
        ReportLogoSlot slot,
        byte[] fileBytes,
        string fileName,
        string contentType,
        CancellationToken cancellationToken = default)
    {
        var (normalizedBytes, normalizedContentType, normalizedExt) = ValidateAndNormalizeImage(fileBytes, contentType);
        var slotKey = ReportLogoSlots.ToApiKey(slot);
        var version = DateTime.UtcNow.Ticks.ToString();
        var cleanFileName = SanitizeFileName(fileName, slotKey, normalizedExt);

        using var scope = _scopeFactory.CreateScope();
        var configRepo = scope.ServiceProvider.GetRequiredService<ISystemConfigRepository>();
        var unitOfWork = scope.ServiceProvider.GetRequiredService<IUnitOfWork>();
        var storageService = TryResolveStorageService(scope.ServiceProvider);

        var (storageKeyConfigKey, versionConfigKey, fileNameConfigKey) = GetConfigKeysForSlot(slot);
        var previousStorageKeyConfig = await configRepo.GetByKeyAsync(storageKeyConfigKey, cancellationToken);
        var previousStorageKey = previousStorageKeyConfig?.Value;

        string storedKey;
        if (storageService != null)
        {
            var r2Key = $"system/branding/report-logos/{slotKey}-{version}{normalizedExt}";
            try
            {
                using var uploadStream = new MemoryStream(normalizedBytes);
                storedKey = await storageService.UploadFileAsync(r2Key, uploadStream, normalizedContentType, cancellationToken);
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "Cloud storage upload failed for report logo slot {Slot}. Falling back to local storage.", slotKey);
                storedKey = await SaveToLocalFallbackAsync(slotKey, version, normalizedExt, normalizedBytes, cancellationToken);
            }
        }
        else
        {
            storedKey = await SaveToLocalFallbackAsync(slotKey, version, normalizedExt, normalizedBytes, cancellationToken);
        }

        await UpsertConfigAsync(
            configRepo,
            storageKeyConfigKey,
            storedKey,
            $"Storage key for custom {slotKey} report logo.",
            isPublic: false,
            cancellationToken);

        await UpsertConfigAsync(
            configRepo,
            versionConfigKey,
            version,
            $"Cache-busting version token for {slotKey} report logo.",
            isPublic: true,
            cancellationToken);

        await UpsertConfigAsync(
            configRepo,
            fileNameConfigKey,
            cleanFileName,
            $"Display file name for custom {slotKey} report logo.",
            isPublic: true,
            cancellationToken);

        await unitOfWork.SaveChangesAsync(cancellationToken);

        // Clean up previous custom logo object best-effort after DB commit
        if (!string.IsNullOrWhiteSpace(previousStorageKey) &&
            !string.Equals(previousStorageKey, storedKey, StringComparison.Ordinal))
        {
            await DeleteStoredObjectBestEffortAsync(previousStorageKey, storageService, cancellationToken);
        }

        InvalidateCache();

        var updatedAsset = await GetLogoAssetAsync(slot, cancellationToken);
        return ToMetadataDto(updatedAsset);
    }

    public async Task<ReportLogoMetadataDto> ResetLogoAsync(ReportLogoSlot slot, CancellationToken cancellationToken = default)
    {
        var slotKey = ReportLogoSlots.ToApiKey(slot);
        var version = DateTime.UtcNow.Ticks.ToString();

        using var scope = _scopeFactory.CreateScope();
        var configRepo = scope.ServiceProvider.GetRequiredService<ISystemConfigRepository>();
        var unitOfWork = scope.ServiceProvider.GetRequiredService<IUnitOfWork>();
        var storageService = TryResolveStorageService(scope.ServiceProvider);

        var (storageKeyConfigKey, versionConfigKey, fileNameConfigKey) = GetConfigKeysForSlot(slot);
        var existingStorageKey = (await configRepo.GetByKeyAsync(storageKeyConfigKey, cancellationToken))?.Value;

        await UpsertConfigAsync(
            configRepo,
            storageKeyConfigKey,
            string.Empty,
            $"Storage key for custom {slotKey} report logo.",
            isPublic: false,
            cancellationToken);

        await UpsertConfigAsync(
            configRepo,
            versionConfigKey,
            version,
            $"Cache-busting version token for {slotKey} report logo.",
            isPublic: true,
            cancellationToken);

        await UpsertConfigAsync(
            configRepo,
            fileNameConfigKey,
            string.Empty,
            $"Display file name for custom {slotKey} report logo.",
            isPublic: true,
            cancellationToken);

        await unitOfWork.SaveChangesAsync(cancellationToken);

        if (!string.IsNullOrWhiteSpace(existingStorageKey))
        {
            await DeleteStoredObjectBestEffortAsync(existingStorageKey, storageService, cancellationToken);
        }

        InvalidateCache();

        var updatedAsset = await GetLogoAssetAsync(slot, cancellationToken);
        return ToMetadataDto(updatedAsset);
    }

    public void InvalidateCache()
    {
        _memoryCache.Remove(CacheKey);
    }

    private async Task<ReportLogoAsset> ResolveSlotAssetAsync(
        ReportLogoSlot slot,
        IReadOnlyList<SystemConfig> configs,
        IStorageService? storageService,
        CancellationToken cancellationToken)
    {
        var (storageKeyConfigKey, versionConfigKey, fileNameConfigKey) = GetConfigKeysForSlot(slot);

        var storageKeyConfig = configs.FirstOrDefault(c =>
            string.Equals(c.Key, storageKeyConfigKey, StringComparison.OrdinalIgnoreCase));
        var versionConfig = configs.FirstOrDefault(c =>
            string.Equals(c.Key, versionConfigKey, StringComparison.OrdinalIgnoreCase));
        var fileNameConfig = configs.FirstOrDefault(c =>
            string.Equals(c.Key, fileNameConfigKey, StringComparison.OrdinalIgnoreCase));

        var storageKey = storageKeyConfig?.Value?.Trim();
        var version = string.IsNullOrWhiteSpace(versionConfig?.Value) ? DefaultVersion : versionConfig.Value.Trim();

        if (!string.IsNullOrWhiteSpace(storageKey))
        {
            var downloaded = await TryLoadStoredBytesAsync(storageKey, storageService, cancellationToken);
            if (downloaded != null && downloaded.Length > 0)
            {
                var contentType = InferContentTypeFromBytes(downloaded);
                var displayFileName = !string.IsNullOrWhiteSpace(fileNameConfig?.Value)
                    ? fileNameConfig.Value.Trim()
                    : Path.GetFileName(storageKey);

                return new ReportLogoAsset(
                    slot,
                    ReportLogoSlots.ToApiKey(slot),
                    downloaded,
                    contentType,
                    version,
                    IsCustom: true,
                    FileName: displayFileName,
                    UpdatedAt: storageKeyConfig?.LastModifiedAt ?? storageKeyConfig?.CreatedAt);
            }

            _logger.LogWarning(
                "Configured custom report logo for slot '{Slot}' (key: '{StorageKey}') could not be retrieved. Falling back to built-in default.",
                ReportLogoSlots.ToApiKey(slot),
                storageKey);
        }

        return BuildDefaultAsset(slot, version);
    }

    private static ReportLogoBundle BuildDefaultBundle(bool applyToEmails) =>
        new(
            BuildDefaultAsset(ReportLogoSlot.LeftSeal, DefaultVersion),
            BuildDefaultAsset(ReportLogoSlot.AgencySeal, DefaultVersion),
            applyToEmails);

    private static ReportLogoAsset BuildDefaultAsset(ReportLogoSlot slot, string version)
    {
        var bytes = slot == ReportLogoSlot.LeftSeal
            ? BundledLeftSealBytes.Value
            : BundledAgencySealBytes.Value;

        var defaultFileName = slot == ReportLogoSlot.LeftSeal ? "ph-seal.png" : "ntc-Logo.png";

        return new ReportLogoAsset(
            slot,
            ReportLogoSlots.ToApiKey(slot),
            bytes,
            "image/png",
            string.IsNullOrWhiteSpace(version) ? DefaultVersion : version,
            IsCustom: false,
            FileName: defaultFileName,
            UpdatedAt: null);
    }

    private static ReportLogoMetadataDto ToMetadataDto(ReportLogoAsset asset)
    {
        var url = $"/api/v2/system-config/report-logos/{asset.SlotKey}?v={Uri.EscapeDataString(asset.Version)}";
        return new ReportLogoMetadataDto(
            asset.SlotKey,
            ReportLogoSlots.GetDisplayLabel(asset.Slot),
            ReportLogoSlots.GetDescription(asset.Slot),
            asset.IsCustom,
            asset.FileName,
            asset.ContentType,
            asset.Version,
            asset.UpdatedAt,
            url);
    }

    private static (string StorageKeyConfigKey, string VersionConfigKey, string FileNameConfigKey) GetConfigKeysForSlot(ReportLogoSlot slot) =>
        slot switch
        {
            ReportLogoSlot.LeftSeal => (
                ReportLogoConfigKeys.LeftStorageKey,
                ReportLogoConfigKeys.LeftVersion,
                ReportLogoConfigKeys.LeftFileName),
            ReportLogoSlot.AgencySeal => (
                ReportLogoConfigKeys.AgencyStorageKey,
                ReportLogoConfigKeys.AgencyVersion,
                ReportLogoConfigKeys.AgencyFileName),
            _ => throw new ArgumentOutOfRangeException(nameof(slot), slot, "Unsupported report logo slot.")
        };

    private static async Task UpsertConfigAsync(
        ISystemConfigRepository configRepo,
        string key,
        string value,
        string description,
        bool isPublic,
        CancellationToken cancellationToken)
    {
        var existing = await configRepo.GetByKeyAsync(key, cancellationToken);
        if (existing == null)
        {
            await configRepo.AddAsync(new SystemConfig
            {
                Category = ReportLogoConfigKeys.Category,
                Key = key,
                Value = value,
                Description = description,
                DataType = "String",
                IsPublic = isPublic
            }, cancellationToken);
        }
        else
        {
            existing.Category = ReportLogoConfigKeys.Category;
            existing.Value = value;
            existing.Description = description;
            existing.IsPublic = isPublic;
            configRepo.Update(existing);
        }
    }

    private IStorageService? TryResolveStorageService(IServiceProvider serviceProvider)
    {
        try
        {
            return serviceProvider.GetService<IStorageService>();
        }
        catch (Exception ex)
        {
            _logger.LogDebug(ex, "Cloudflare R2 storage service is not configured in this environment. Using local report-logo fallback storage.");
            return null;
        }
    }

    private async Task<string> SaveToLocalFallbackAsync(
        string slotKey,
        string version,
        string extension,
        byte[] bytes,
        CancellationToken cancellationToken)
    {
        Directory.CreateDirectory(_localFallbackDirectory);
        var fileName = $"{slotKey}-{version}{extension}";
        var fullPath = Path.Combine(_localFallbackDirectory, fileName);
        await File.WriteAllBytesAsync(fullPath, bytes, cancellationToken);
        return $"{LocalKeyPrefix}{fileName}";
    }

    private async Task<byte[]?> TryLoadStoredBytesAsync(
        string storageKey,
        IStorageService? storageService,
        CancellationToken cancellationToken)
    {
        if (storageKey.StartsWith(LocalKeyPrefix, StringComparison.OrdinalIgnoreCase))
        {
            var relativeName = Path.GetFileName(storageKey[LocalKeyPrefix.Length..]);
            if (string.IsNullOrWhiteSpace(relativeName))
            {
                return null;
            }

            var fullPath = Path.Combine(_localFallbackDirectory, relativeName);
            if (!File.Exists(fullPath))
            {
                return null;
            }

            return await File.ReadAllBytesAsync(fullPath, cancellationToken);
        }

        if (storageService == null)
        {
            return null;
        }

        try
        {
            await using var stream = await storageService.DownloadFileAsync(storageKey, cancellationToken);
            using var ms = new MemoryStream();
            await stream.CopyToAsync(ms, cancellationToken);
            return ms.ToArray();
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Failed to download report logo '{StorageKey}' from cloud storage.", storageKey);
            return null;
        }
    }

    private async Task DeleteStoredObjectBestEffortAsync(
        string storageKey,
        IStorageService? storageService,
        CancellationToken cancellationToken)
    {
        try
        {
            if (storageKey.StartsWith(LocalKeyPrefix, StringComparison.OrdinalIgnoreCase))
            {
                var relativeName = Path.GetFileName(storageKey[LocalKeyPrefix.Length..]);
                if (!string.IsNullOrWhiteSpace(relativeName))
                {
                    var fullPath = Path.Combine(_localFallbackDirectory, relativeName);
                    if (File.Exists(fullPath))
                    {
                        File.Delete(fullPath);
                    }
                }
                return;
            }

            if (storageService != null)
            {
                await storageService.DeleteFileAsync(storageKey, cancellationToken);
            }
        }
        catch (Exception ex)
        {
            _logger.LogDebug(ex, "Best-effort cleanup failed for superseded report logo '{StorageKey}'.", storageKey);
        }
    }

    private static (byte[] Bytes, string ContentType, string Extension) ValidateAndNormalizeImage(byte[] fileBytes, string? declaredContentType)
    {
        if (fileBytes == null || fileBytes.Length == 0)
        {
            throw new ArgumentException("Logo image payload is empty.", nameof(fileBytes));
        }

        using var bitmap = SKBitmap.Decode(fileBytes);
        if (bitmap == null || bitmap.Width <= 0 || bitmap.Height <= 0)
        {
            throw new ArgumentException("The uploaded file could not be decoded as a valid image.");
        }

        if (bitmap.Width > MaxImageDimensionPx || bitmap.Height > MaxImageDimensionPx)
        {
            throw new ArgumentException($"Image dimensions exceed the maximum allowed size of {MaxImageDimensionPx}x{MaxImageDimensionPx} pixels.");
        }

        var detectedType = InferContentTypeFromBytes(fileBytes);
        if (detectedType == "image/png")
        {
            return (fileBytes, "image/png", ".png");
        }

        if (detectedType == "image/jpeg")
        {
            return (fileBytes, "image/jpeg", ".jpg");
        }

        // Convert WebP or other Skia-decodable formats to lossless PNG so QuestPDF and iText render reliably
        using var image = SKImage.FromBitmap(bitmap);
        using var encoded = image.Encode(SKEncodedImageFormat.Png, 100);
        if (encoded == null)
        {
            throw new InvalidOperationException("Failed to normalize uploaded logo image to PNG.");
        }

        return (encoded.ToArray(), "image/png", ".png");
    }

    private static string InferContentTypeFromBytes(byte[] bytes)
    {
        if (bytes.Length >= 8 &&
            bytes[0] == 0x89 && bytes[1] == 0x50 && bytes[2] == 0x4E && bytes[3] == 0x47)
        {
            return "image/png";
        }

        if (bytes.Length >= 3 &&
            bytes[0] == 0xFF && bytes[1] == 0xD8 && bytes[2] == 0xFF)
        {
            return "image/jpeg";
        }

        if (bytes.Length >= 12 &&
            bytes[0] == 0x52 && bytes[1] == 0x49 && bytes[2] == 0x46 && bytes[3] == 0x46 &&
            bytes[8] == 0x57 && bytes[9] == 0x45 && bytes[10] == 0x42 && bytes[11] == 0x50)
        {
            return "image/webp";
        }

        return "image/png";
    }

    private static string SanitizeFileName(string? fileName, string slotKey, string ext)
    {
        var baseName = Path.GetFileName(fileName ?? string.Empty).Trim();
        if (string.IsNullOrWhiteSpace(baseName))
        {
            return $"{slotKey}{ext}";
        }

        var invalid = Path.GetInvalidFileNameChars();
        var cleaned = new string(baseName.Where(c => !invalid.Contains(c)).ToArray());
        return string.IsNullOrWhiteSpace(cleaned) ? $"{slotKey}{ext}" : cleaned;
    }

    internal static byte[] LoadBundledLogoBytes(params string[] candidateFileNames)
    {
        // 1. Check embedded assembly resource first (guaranteed across dev/tests/containers)
        var asm = typeof(ReportLogoProvider).Assembly;
        foreach (var fileName in candidateFileNames)
        {
            var resourceName = asm.GetManifestResourceNames()
                .FirstOrDefault(n => n.EndsWith($".{fileName}", StringComparison.OrdinalIgnoreCase));
            if (resourceName != null)
            {
                using var stream = asm.GetManifestResourceStream(resourceName);
                if (stream != null)
                {
                    using var ms = new MemoryStream();
                    stream.CopyTo(ms);
                    if (ms.Length > 0)
                    {
                        return ms.ToArray();
                    }
                }
            }
        }

        // 2. Fallback to disk search paths
        var searchRoots = new[]
        {
            AppContext.BaseDirectory,
            Directory.GetCurrentDirectory(),
            Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "..", "..", "..", "..", "EDGE.Infrastructure")),
            Path.GetFullPath(Path.Combine(Directory.GetCurrentDirectory(), "apps", "backend", "EDGE.Infrastructure"))
        };

        foreach (var root in searchRoots.Distinct(StringComparer.OrdinalIgnoreCase))
        {
            foreach (var fileName in candidateFileNames)
            {
                var path = Path.Combine(root, "Printing", "Assets", "Logos", fileName);
                if (File.Exists(path))
                {
                    return File.ReadAllBytes(path);
                }
            }
        }

        return Array.Empty<byte>();
    }
}
