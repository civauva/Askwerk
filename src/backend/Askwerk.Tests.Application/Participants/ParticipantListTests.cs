// SPDX-License-Identifier: AGPL-3.0-only
using System.Text;
using Askwerk.Application.Participants;

namespace Askwerk.Tests.Application.Participants;

/// <summary>
/// Participant lists as other tools write them (AWK-127): LimeSurvey's participant CSV with "attribute_N &lt;name&gt;"
/// headers, saved by Excel on Windows (Windows-1252), and the German short headers lead systems use.
/// </summary>
public sealed class ParticipantListTests
{
    private const string LimeSurveyList =
        "attribute_1 <anrede>;firstname;lastname;attribute_5 <gebdat>;email;attribute_2 <personnr>;attribute_9 <Straße>;attribute_10 <PLZ>;attribute_11 <Ort>;token\r\n" +
        "Sehr geehrte Frau Müller;Jördis;Müller;1980-04-01;joerdis@example.org;4711;Hauptstraße 1;1010;Wien;A1B2C3D4E5F601\r\n";

    [Fact]
    public void AWindows1252File_KeepsItsUmlauts()
    {
        var rows = ParticipantList.ReadTable("people.csv", Windows1252(LimeSurveyList));

        Assert.Equal(["Sehr geehrte Frau Müller", "Jördis", "Müller"], rows[1].Take(3));
        Assert.Equal("Hauptstraße 1", rows[1][6]);
    }

    [Fact]
    public void AUtf8File_IsReadAsBefore()
    {
        var rows = ParticipantList.ReadTable("people.csv", [.. Encoding.UTF8.GetPreamble(), .. Encoding.UTF8.GetBytes(LimeSurveyList)]);

        Assert.Equal("Jördis", rows[1][1]);
        Assert.Equal("anrede", rows[0][0]);
    }

    [Fact]
    public void LimeSurveyAttributeHeaders_AreNamedByWhatIsInTheBrackets()
    {
        var header = ParticipantList.ReadTable("people.csv", Windows1252(LimeSurveyList))[0];

        Assert.Equal(["anrede", "firstname", "lastname", "gebdat", "email", "personnr", "Straße", "PLZ", "Ort", "token"], header);
        Assert.Equal(["field", "firstName", "lastName", "birthdate", "email", "externalId", "street", "zip", "city", "token"], header.Select(ParticipantList.Guess));
    }

    [Theory]
    [InlineData("personnr", "externalId")]
    [InlineData("Pers.-Nr.", "externalId")]
    [InlineData("gebdat", "birthdate")]
    [InlineData("Geb.-Datum", "birthdate")]
    [InlineData("attribute_3 <kundennr>", "customerId")]
    [InlineData("attribute_12 <Telefonnummer>", "field")]
    public void ShortGermanHeaders_AreGuessed(string header, string guess) => Assert.Equal(guess, ParticipantList.Guess(header));

    [Fact]
    public void OnlyTheLimeSurveyPattern_LosesItsPrefix()
    {
        Assert.Equal("anrede", ParticipantList.Header("attribute_1 <anrede>"));
        Assert.Equal("Notes <internal>", ParticipantList.Header("Notes <internal>"));
        Assert.Equal("attribute_4", ParticipantList.Header("attribute_4"));
    }

    private static byte[] Windows1252(string text)
    {
        Encoding.RegisterProvider(CodePagesEncodingProvider.Instance);

        return Encoding.GetEncoding(1252).GetBytes(text);
    }
}
