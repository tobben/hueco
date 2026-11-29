namespace Cloze.Data;

/// <summary>Vem som gör anropet. <see cref="ClozeDb"/> filtrerar all användardata på <see cref="UserId"/>.</summary>
public interface ICurrentUser
{
    Guid? UserId { get; }
}
