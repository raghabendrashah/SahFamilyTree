using System.Text.Json;
using Microsoft.AspNetCore.Mvc;
using SahFamilyTree.Data;
using SahFamilyTree.Models;

namespace SahFamilyTree.Controllers;

[ApiController]
[Route("api/people")]
public sealed class PeopleController(FamilyDatabase database) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<IReadOnlyList<PersonRecord>>> GetAll()
    {
        return Ok(await database.GetAllAsync());
    }

    [HttpGet("{id}")]
    public async Task<ActionResult<PersonRecord>> Get(string id)
    {
        var person = await database.GetAsync(id);
        return person is null ? NotFound() : Ok(person);
    }

    [HttpPost]
    public async Task<ActionResult<PersonRecord>> Create(PersonInput input)
    {
        var person = ToRecord(Guid.NewGuid().ToString("N"), input);
        await database.CreateAsync(person);
        return CreatedAtAction(nameof(Get), new { id = person.Id }, person);
    }

    [HttpPost("{childId}/parents")]
    public async Task<ActionResult<PersonRecord>> AddParent(
        string childId,
        AddParentInput input,
        CancellationToken cancellationToken)
    {
        var parent = ToRecord(Guid.NewGuid().ToString("N"), input.Parent);
        var created = await database.AddParentAsync(
            childId,
            parent,
            input.ExistingParents,
            cancellationToken);
        return created is null
            ? NotFound()
            : CreatedAtAction(nameof(Get), new { id = created.Id }, created);
    }

    [HttpPut("{id}")]
    public async Task<ActionResult<PersonRecord>> Update(string id, PersonInput input)
    {
        var person = ToRecord(id, input);
        return await database.UpdateAsync(person) ? Ok(person) : NotFound();
    }

    [HttpDelete("{id}")]
    public async Task<IActionResult> Delete(string id)
    {
        return await database.DeleteAsync(id) ? NoContent() : NotFound();
    }

    [HttpGet("export")]
    public async Task<IActionResult> Export()
    {
        var people = await database.GetAllAsync();
        var json = JsonSerializer.SerializeToUtf8Bytes(people, new JsonSerializerOptions
        {
            PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
            WriteIndented = true
        });
        return File(json, "application/json", $"family-details-{DateTime.UtcNow:yyyyMMdd}.json");
    }

    private static PersonRecord ToRecord(string id, PersonInput input) => new(
        id,
        input.Name.Trim(),
        input.Relationship.Trim(),
        input.ChildOf.Trim(),
        input.Partners.Trim(),
        input.Side.Trim(),
        string.IsNullOrWhiteSpace(input.Gender) ? null : input.Gender.Trim(),
        input.Deceased,
        input.BirthYear,
        input.DeathYear,
        input.Place.Trim(),
        input.Notes.Trim());
}
