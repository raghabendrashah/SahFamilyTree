using Microsoft.Data.Sqlite;
using SahFamilyTree.Models;

namespace SahFamilyTree.Data;

public sealed class FamilyDatabase
{
    private readonly string _connectionString;

    public FamilyDatabase(IWebHostEnvironment environment, IConfiguration configuration)
    {
        var configured = configuration.GetConnectionString("FamilyDatabase")
            ?? "Data Source=App_Data/family-records.db";
        var connectionString = new SqliteConnectionStringBuilder(configured);
        if (!Path.IsPathRooted(connectionString.DataSource))
        {
            connectionString.DataSource = Path.Combine(environment.ContentRootPath, connectionString.DataSource);
        }

        Directory.CreateDirectory(Path.GetDirectoryName(connectionString.DataSource)!);
        _connectionString = connectionString.ToString();
    }

    public async Task InitializeAsync()
    {
        await using var connection = await OpenConnectionAsync();
        await using var command = connection.CreateCommand();
        command.CommandText = """
            CREATE TABLE IF NOT EXISTS People (
                Id TEXT NOT NULL PRIMARY KEY,
                Name TEXT NOT NULL,
                Relationship TEXT NOT NULL,
                Side TEXT NOT NULL,
                Gender TEXT NULL,
                Deceased INTEGER NOT NULL,
                BirthYear INTEGER NULL,
                DeathYear INTEGER NULL,
                Place TEXT NOT NULL,
                Notes TEXT NOT NULL
            );
            """;
        await command.ExecuteNonQueryAsync();
    }

    public async Task<IReadOnlyList<PersonRecord>> GetAllAsync()
    {
        await using var connection = await OpenConnectionAsync();
        await using var command = connection.CreateCommand();
        command.CommandText = SelectPeopleSql + " ORDER BY Name COLLATE NOCASE, Id;";
        await using var reader = await command.ExecuteReaderAsync();
        var people = new List<PersonRecord>();
        while (await reader.ReadAsync())
        {
            people.Add(ReadPerson(reader));
        }

        return people;
    }

    public async Task<PersonRecord?> GetAsync(string id)
    {
        await using var connection = await OpenConnectionAsync();
        await using var command = connection.CreateCommand();
        command.CommandText = SelectPeopleSql + " WHERE Id = $id;";
        command.Parameters.AddWithValue("$id", id);
        await using var reader = await command.ExecuteReaderAsync();
        return await reader.ReadAsync() ? ReadPerson(reader) : null;
    }

    public async Task CreateAsync(PersonRecord person)
    {
        await using var connection = await OpenConnectionAsync();
        await using var command = connection.CreateCommand();
        command.CommandText = """
            INSERT INTO People (Id, Name, Relationship, Side, Gender, Deceased, BirthYear, DeathYear, Place, Notes)
            VALUES ($id, $name, $relationship, $side, $gender, $deceased, $birthYear, $deathYear, $place, $notes);
            """;
        AddPersonParameters(command, person);
        await command.ExecuteNonQueryAsync();
    }

    public async Task<bool> UpdateAsync(PersonRecord person)
    {
        await using var connection = await OpenConnectionAsync();
        await using var command = connection.CreateCommand();
        command.CommandText = """
            UPDATE People
            SET Name = $name, Relationship = $relationship, Side = $side, Gender = $gender,
                Deceased = $deceased, BirthYear = $birthYear, DeathYear = $deathYear,
                Place = $place, Notes = $notes
            WHERE Id = $id;
            """;
        AddPersonParameters(command, person);
        return await command.ExecuteNonQueryAsync() == 1;
    }

    public async Task<bool> DeleteAsync(string id)
    {
        await using var connection = await OpenConnectionAsync();
        await using var command = connection.CreateCommand();
        command.CommandText = "DELETE FROM People WHERE Id = $id;";
        command.Parameters.AddWithValue("$id", id);
        return await command.ExecuteNonQueryAsync() == 1;
    }

    private async Task<SqliteConnection> OpenConnectionAsync()
    {
        var connection = new SqliteConnection(_connectionString);
        await connection.OpenAsync();
        return connection;
    }

    private static void AddPersonParameters(SqliteCommand command, PersonRecord person)
    {
        command.Parameters.AddWithValue("$id", person.Id);
        command.Parameters.AddWithValue("$name", person.Name);
        command.Parameters.AddWithValue("$relationship", person.Relationship);
        command.Parameters.AddWithValue("$side", person.Side);
        command.Parameters.AddWithValue("$gender", (object?)person.Gender ?? DBNull.Value);
        command.Parameters.AddWithValue("$deceased", person.Deceased ? 1 : 0);
        command.Parameters.AddWithValue("$birthYear", (object?)person.BirthYear ?? DBNull.Value);
        command.Parameters.AddWithValue("$deathYear", (object?)person.DeathYear ?? DBNull.Value);
        command.Parameters.AddWithValue("$place", person.Place);
        command.Parameters.AddWithValue("$notes", person.Notes);
    }

    private static PersonRecord ReadPerson(SqliteDataReader reader) => new(
        reader.GetString(0),
        reader.GetString(1),
        reader.GetString(2),
        reader.GetString(3),
        reader.IsDBNull(4) ? null : reader.GetString(4),
        reader.GetInt32(5) != 0,
        reader.IsDBNull(6) ? null : reader.GetInt32(6),
        reader.IsDBNull(7) ? null : reader.GetInt32(7),
        reader.GetString(8),
        reader.GetString(9));

    private const string SelectPeopleSql =
        "SELECT Id, Name, Relationship, Side, Gender, Deceased, BirthYear, DeathYear, Place, Notes FROM People";
}
