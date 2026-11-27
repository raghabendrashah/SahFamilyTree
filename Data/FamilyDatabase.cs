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
                ChildOf TEXT NOT NULL DEFAULT '',
                Partners TEXT NOT NULL DEFAULT '',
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

        await using var columnsCommand = connection.CreateCommand();
        columnsCommand.CommandText = "PRAGMA table_info(People);";
        await using var reader = await columnsCommand.ExecuteReaderAsync();
        var columns = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        while (await reader.ReadAsync())
        {
            columns.Add(reader.GetString(1));
        }

        await reader.DisposeAsync();
        if (!columns.Contains("ChildOf"))
        {
            await using var migration = connection.CreateCommand();
            migration.CommandText = "ALTER TABLE People ADD COLUMN ChildOf TEXT NOT NULL DEFAULT '';";
            await migration.ExecuteNonQueryAsync();
        }
        if (!columns.Contains("Partners"))
        {
            await using var migration = connection.CreateCommand();
            migration.CommandText = "ALTER TABLE People ADD COLUMN Partners TEXT NOT NULL DEFAULT '';";
            await migration.ExecuteNonQueryAsync();
        }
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
            INSERT INTO People (Id, Name, Relationship, ChildOf, Partners, Side, Gender, Deceased, BirthYear, DeathYear, Place, Notes)
            VALUES ($id, $name, $relationship, $childOf, $partners, $side, $gender, $deceased, $birthYear, $deathYear, $place, $notes);
            """;
        AddPersonParameters(command, person);
        await command.ExecuteNonQueryAsync();
    }

    public async Task<PersonRecord?> AddParentAsync(
        string childId,
        PersonRecord parent,
        string existingParents,
        CancellationToken cancellationToken)
    {
        await using var connection = await OpenConnectionAsync();
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);

        await using var childCommand = connection.CreateCommand();
        childCommand.Transaction = (SqliteTransaction)transaction;
        childCommand.CommandText = SelectPeopleSql + " WHERE Id = $id;";
        childCommand.Parameters.AddWithValue("$id", childId);
        await using var reader = await childCommand.ExecuteReaderAsync(cancellationToken);
        if (!await reader.ReadAsync(cancellationToken))
        {
            await reader.DisposeAsync();
            await transaction.RollbackAsync(cancellationToken);
            return null;
        }

        var child = ReadPerson(reader);
        await reader.DisposeAsync();

        await using var insertCommand = connection.CreateCommand();
        insertCommand.Transaction = (SqliteTransaction)transaction;
        insertCommand.CommandText = """
            INSERT INTO People (Id, Name, Relationship, ChildOf, Partners, Side, Gender, Deceased, BirthYear, DeathYear, Place, Notes)
            VALUES ($id, $name, $relationship, $childOf, $partners, $side, $gender, $deceased, $birthYear, $deathYear, $place, $notes);
            """;
        AddPersonParameters(insertCommand, parent);
        await insertCommand.ExecuteNonQueryAsync(cancellationToken);

        var parentNames = existingParents
            .Split('&', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries)
            .Append(parent.Name)
            .Distinct(StringComparer.OrdinalIgnoreCase);
        await using var updateCommand = connection.CreateCommand();
        updateCommand.Transaction = (SqliteTransaction)transaction;
        updateCommand.CommandText = "UPDATE People SET ChildOf = $childOf WHERE Id = $id;";
        updateCommand.Parameters.AddWithValue("$childOf", string.Join(" & ", parentNames));
        updateCommand.Parameters.AddWithValue("$id", child.Id);
        await updateCommand.ExecuteNonQueryAsync(cancellationToken);

        await transaction.CommitAsync(cancellationToken);
        return parent;
    }

    public async Task<bool> UpdateAsync(PersonRecord person)
    {
        await using var connection = await OpenConnectionAsync();
        await using var command = connection.CreateCommand();
        command.CommandText = """
            UPDATE People
            SET Name = $name, Relationship = $relationship, ChildOf = $childOf, Partners = $partners,
                Side = $side, Gender = $gender,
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
        command.Parameters.AddWithValue("$childOf", person.ChildOf);
        command.Parameters.AddWithValue("$partners", person.Partners);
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
        reader.GetString(4),
        reader.GetString(5),
        reader.IsDBNull(6) ? null : reader.GetString(6),
        reader.GetInt32(7) != 0,
        reader.IsDBNull(8) ? null : reader.GetInt32(8),
        reader.IsDBNull(9) ? null : reader.GetInt32(9),
        reader.GetString(10),
        reader.GetString(11));

    private const string SelectPeopleSql =
        "SELECT Id, Name, Relationship, ChildOf, Partners, Side, Gender, Deceased, BirthYear, DeathYear, Place, Notes FROM People";
}
