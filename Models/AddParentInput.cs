using System.ComponentModel.DataAnnotations;

namespace SahFamilyTree.Models;

public sealed class AddParentInput
{
    [Required]
    public PersonInput Parent { get; set; } = new();

    [StringLength(240)]
    public string ExistingParents { get; set; } = "";
}
