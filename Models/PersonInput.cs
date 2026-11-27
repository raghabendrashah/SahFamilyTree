using System.ComponentModel.DataAnnotations;

namespace SahFamilyTree.Models;

public sealed class PersonInput
{
    [Required, StringLength(120)]
    public string Name { get; set; } = "";

    [StringLength(100)]
    public string Relationship { get; set; } = "";

    [StringLength(240)]
    public string ChildOf { get; set; } = "";

    [StringLength(300)]
    public string Partners { get; set; } = "";

    [StringLength(60)]
    public string Side { get; set; } = "Family";

    [StringLength(20)]
    public string? Gender { get; set; }

    public bool Deceased { get; set; }

    [Range(1, 9999)]
    public int? BirthYear { get; set; }

    [Range(1, 9999)]
    public int? DeathYear { get; set; }

    [StringLength(160)]
    public string Place { get; set; } = "";

    [StringLength(1000)]
    public string Notes { get; set; } = "";
}
