using Microsoft.OpenApi.Models;
using Swashbuckle.AspNetCore.SwaggerGen;

namespace Cloze.Api;

/// <summary>
/// En nullable objektegenskap blir i OpenAPI 3.0 en ren <c>$ref</c> som tappar att värdet kan vara null, så klientens typer och mockens
/// kontraktstest skulle tro att fältet alltid finns. Det här gör <c>StatsDto.Coverage</c> till <c>allOf: [$ref]</c> med <c>nullable: true</c>
/// (till skillnad från <c>UseAllOfToExtendReferenceSchemas</c>, som skulle skriva om alla objektegenskaper i schemat).
/// </summary>
public sealed class NullableObjectSchemaFilter : ISchemaFilter
{
    public void Apply(OpenApiSchema schema, SchemaFilterContext context)
    {
        if (context.Type != typeof(StatsDto) || !schema.Properties.TryGetValue("coverage", out var prop) || prop.Reference is null) return;
        schema.Properties["coverage"] = new OpenApiSchema { AllOf = [prop], Nullable = true };
    }
}
