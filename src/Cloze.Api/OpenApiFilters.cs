using Microsoft.OpenApi.Models;
using Swashbuckle.AspNetCore.SwaggerGen;

namespace Cloze.Api;

/// <summary>
/// En nullable objektegenskap blir i OpenAPI 3.0 en ren <c>$ref</c> som tappar att värdet kan vara null, så klientens typer och mockens
/// kontraktstest skulle tro att fältet alltid finns. Det här gör de nullable objektegenskaperna (<c>StatsDto.Coverage</c> och veckorapportens
/// <c>WeakGrammar</c>, <c>WeakError</c> och <c>Suggestion</c>) till <c>allOf: [$ref]</c> med <c>nullable: true</c>
/// (till skillnad från <c>UseAllOfToExtendReferenceSchemas</c>, som skulle skriva om alla objektegenskaper i schemat).
/// </summary>
public sealed class NullableObjectSchemaFilter : ISchemaFilter
{
    private static readonly Dictionary<Type, string[]> NullableObjects = new()
    {
        [typeof(StatsDto)] = ["coverage"],
        [typeof(WeekReportDto)] = ["weakGrammar", "weakError", "suggestion"],
    };

    public void Apply(OpenApiSchema schema, SchemaFilterContext context)
    {
        if (!NullableObjects.TryGetValue(context.Type, out var names)) return;
        foreach (var name in names)
            if (schema.Properties.TryGetValue(name, out var prop) && prop.Reference is not null)
                schema.Properties[name] = new OpenApiSchema { AllOf = [prop], Nullable = true };
    }
}
