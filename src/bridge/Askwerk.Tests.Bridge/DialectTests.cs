// SPDX-License-Identifier: Apache-2.0
using Askwerk.Bridge;

namespace Askwerk.Tests.Bridge;

/// <summary>What differs per database (W50, AWK-106): quoting, returning a new key, and values for each column type.</summary>
public sealed class DialectTests
{
    private static readonly string[] Columns = ["a"];
    private static readonly string[] Parameters = ["@p0"];

    [Fact]
    public void Names_AreQuotedPartByPart_AndQuotesInsideAreDoubled()
    {
        Assert.Equal("[dbo].[an]]swer]", new SqlServerDatabase("").Quote("dbo.an]swer"));
        Assert.Equal("\"public\".\"an\"\"swer\"", new PostgresDatabase("").Quote("public.an\"swer"));
        Assert.Equal("`an``swer`", new MySqlDatabase("").Quote("an`swer"));
    }

    [Fact]
    public void TheNewKey_ComesBackTheWayEachDatabaseGivesIt()
    {
        Assert.Equal("INSERT INTO t (a) OUTPUT INSERTED.id VALUES (@p0)", new SqlServerDatabase("").Insert("t", Columns, Parameters, "id"));
        Assert.Equal("INSERT INTO t (a) VALUES (@p0) RETURNING id", new PostgresDatabase("").Insert("t", Columns, Parameters, "id"));
        Assert.Equal("INSERT INTO t (a) VALUES (@p0); SELECT LAST_INSERT_ID()", new MySqlDatabase("").Insert("t", Columns, Parameters, "id"));
    }

    [Fact]
    public void Values_FitTheirColumn_OrSayWhyNot()
    {
        var at = new DateTimeOffset(2026, 11, 27, 9, 30, 0, TimeSpan.FromHours(1));
        var id = Guid.Parse("0199f1c2-0000-7000-8000-0000000000aa");

        Assert.Equal(9.5m, RowWriter.Converted("decimal", "score", "9.5"));
        Assert.Null(RowWriter.Converted("int", "score", ""));
        Assert.Equal("", RowWriter.Converted("nvarchar", "note", ""));
        Assert.Equal(id.ToString(), RowWriter.Converted("varchar", "response_id", id));
        Assert.Equal(id, RowWriter.Converted("uuid", "response_id", id.ToString()));
        Assert.Equal(new DateTime(2026, 11, 27, 8, 30, 0), RowWriter.Converted("datetime2", "completed_on", at));
        Assert.Equal(DateTimeKind.Utc, ((DateTime)RowWriter.Converted("timestamp with time zone", "completed_on", at)!).Kind);
        Assert.Equal(true, RowWriter.Converted("bit", "agreed", "1"));
        Assert.Contains("is no number for score", Assert.Throws<ValueException>(() => RowWriter.Converted("int", "score", "nine")).Message, StringComparison.Ordinal);
        Assert.Equal("number", Database.Kind("bigint"));
        Assert.Equal("other", Database.Kind("varbinary"));
    }
}
