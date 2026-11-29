using Cloze.Data;
using Microsoft.EntityFrameworkCore;

namespace Cloze.Api.Auth;

/// <summary>Avgör vilken kurs ett anrop gäller: <c>?course=</c> om den anges, annars användarens aktiva kurs.</summary>
public class CourseContext(ClozeDb db, ICurrentUser currentUser)
{
    /// <summary>Returnerar null om kursen inte finns eller användaren inte är inskriven i den.</summary>
    public async Task<int?> ResolveAsync(int? requested, CancellationToken ct)
    {
        var userId = currentUser.Required();
        var enrolled = await db.UserCourses.AsNoTracking()
            .Where(uc => uc.UserId == userId).Select(uc => uc.CourseId).ToListAsync(ct);
        if (requested is { } id) return enrolled.Contains(id) ? id : null;

        var active = await db.Users.AsNoTracking().Where(u => u.Id == userId).Select(u => u.ActiveCourseId).FirstOrDefaultAsync(ct);
        if (active is { } a && enrolled.Contains(a)) return a;
        return enrolled.Count > 0 ? enrolled.Min() : null;
    }
}
