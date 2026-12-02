using System;
using System.Text.Json;
using System.Text.Json.Serialization;
using EDGE.Application.Common.Helpers;

namespace EDGE.Application.Common.JsonConverters;

/// <summary>
/// Global System.Text.Json string converter that normalizes incoming JSON string values to Unicode NFC
/// and strips hazardous non-printable control characters (such as NUL '\0') while preserving all
/// legitimate special characters (Ñ/ñ, punctuation, quotes, ampersands, technical/currency symbols).
/// </summary>
public sealed class UnicodeNormalizingStringJsonConverter : JsonConverter<string>
{
    public override string? Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options)
    {
        if (reader.TokenType == JsonTokenType.Null)
        {
            return null;
        }

        var raw = reader.GetString();
        return TextNormalizationHelper.NormalizeUnicodeInput(raw);
    }

    public override void Write(Utf8JsonWriter writer, string value, JsonSerializerOptions options)
    {
        writer.WriteStringValue(value);
    }
}
