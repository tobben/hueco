using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;

namespace Cloze.Data;

/// <summary>Används av <c>dotnet ef</c> vid design-tid.</summary>
public class ClozeDbFactory : IDesignTimeDbContextFactory<ClozeDb>
{
    public ClozeDb CreateDbContext(string[] args)
    {
        var cs = Environment.GetEnvironmentVariable("ConnectionStrings__Cloze")
                 ?? "Host=localhost;Database=cloze;Username=cloze;Password=cloze";
        var options = new DbContextOptionsBuilder<ClozeDb>().UseNpgsql(cs).Options;
        return new ClozeDb(options);
    }
}
