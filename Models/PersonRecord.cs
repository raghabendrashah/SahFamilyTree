namespace SahFamilyTree.Models;

public sealed record PersonRecord(
    string Id,
    string Name,
    string Relationship,
    string Side,
    string? Gender,
    bool Deceased,
    int? BirthYear,
    int? DeathYear,
    string Place,
    string Notes);
