// SPDX-License-Identifier: AGPL-3.0-only
using System.IO.Compression;
using Askwerk.Domain.Surveys;

namespace Askwerk.Tests.Domain.Surveys;

/// <summary>What a file upload question takes (AWK-102): told by the content, never by the name.</summary>
public sealed class FileUploadsTests
{
    private static readonly byte[] Png = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0];
    private static readonly byte[] Jpeg = [0xFF, 0xD8, 0xFF, 0xE0, 0, 0, 0, 0, 0, 0, 0, 0];
    private static readonly byte[] Pdf = "%PDF-1.7\n1 0 obj"u8.ToArray();
    private static readonly byte[] Heic = [0, 0, 0, 0x18, .. "ftypheic"u8.ToArray(), 0, 0, 0, 0];

    /// <summary>A zip container holding the named parts, each with a little text.</summary>
    private static byte[] Zip(params string[] parts)
    {
        using var buffer = new MemoryStream();

        using (var archive = new ZipArchive(buffer, ZipArchiveMode.Create, leaveOpen: true))
        {
            foreach (var part in parts)
            {
                using var writer = new StreamWriter(archive.CreateEntry(part).Open());
                writer.Write("<x/>");
            }
        }

        return buffer.ToArray();
    }

    private static Question Upload(IReadOnlyList<string>? kinds = null, int? count = null) =>
        new("q1", "RECEIPT", QuestionType.File, new TranslatedText(new Dictionary<string, string> { ["en"] = "Receipt" }), Required: false, Upload: kinds is null && count is null ? null : new UploadSettings(kinds, count));

    [Fact]
    public void Detect_PicturesAndPdf_AreToldByTheirFirstBytes()
    {
        Assert.Equal(new DetectedFile("pictures", "image/png", "png"), FileUploads.Detect(Png));
        Assert.Equal(new DetectedFile("pictures", "image/jpeg", "jpg"), FileUploads.Detect(Jpeg));
        Assert.Equal(new DetectedFile("pictures", "image/heic", "heic"), FileUploads.Detect(Heic));
        Assert.Equal(new DetectedFile("pdf", "application/pdf", "pdf"), FileUploads.Detect(Pdf));
    }

    [Fact]
    public void Detect_OfficeDocuments_AreToldByTheirMainPart()
    {
        Assert.Equal(new DetectedFile("office", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "docx"), FileUploads.Detect(Zip("[Content_Types].xml", "word/document.xml")));
        Assert.Equal(new DetectedFile("office", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "xlsx"), FileUploads.Detect(Zip("[Content_Types].xml", "xl/workbook.xml")));
        Assert.Equal(new DetectedFile("office", "application/vnd.openxmlformats-officedocument.presentationml.presentation", "pptx"), FileUploads.Detect(Zip("[Content_Types].xml", "ppt/presentation.xml")));
    }

    [Fact]
    public void Detect_OtherZipsAndMacros_AreRefused()
    {
        Assert.Null(FileUploads.Detect(Zip("readme.txt")));
        Assert.Null(FileUploads.Detect(Zip("word/document.xml")));
        Assert.Null(FileUploads.Detect(Zip("[Content_Types].xml", "word/document.xml", "word/vbaProject.bin")));
        Assert.Null(FileUploads.Detect([0x50, 0x4B, 0x03, 0x04, 1, 2, 3]));
    }

    [Fact]
    public void Detect_TextThatClaimsToBeAPdf_IsRefused()
    {
        Assert.Null(FileUploads.Detect("This is not a PDF at all"u8.ToArray()));
        Assert.Null(FileUploads.Detect([]));
    }

    [Fact]
    public void KindsOf_NoSettings_ArePicturesAndPdf()
    {
        Assert.Equal(["pictures", "pdf"], FileUploads.KindsOf(Upload()));
        Assert.Equal(["office"], FileUploads.KindsOf(Upload(["office"])));
    }

    [Fact]
    public void CountOf_NoSettings_IsOne()
    {
        Assert.Equal(1, FileUploads.CountOf(Upload()));
        Assert.Equal(5, FileUploads.CountOf(Upload(count: 5)));
    }

    [Fact]
    public void Check_MoreFilesThanTheQuestionTakes_IsTooMany()
    {
        var question = Upload(count: 1);
        var value = new AnswerValue(Files: [new AnswerFile(Guid.Parse("0199a0b0-0000-7000-8000-000000000001"), "a.pdf", 10), new AnswerFile(Guid.Parse("0199a0b0-0000-7000-8000-000000000002"), "b.pdf", 10)]);

        var problem = AnswerRules.Check(question, value, new DateOnly(2026, 11, 26));

        Assert.Equal("files-too-many", problem);
    }

    [Fact]
    public void Check_RequiredWithoutAFile_IsRequired()
    {
        var question = Upload() with { Required = true };

        var problem = AnswerRules.Check(question, new AnswerValue(Files: []), new DateOnly(2026, 11, 26));

        Assert.Equal("required", problem);
    }

    [Fact]
    public void Check_OneFile_IsFine()
    {
        var value = new AnswerValue(Files: [new AnswerFile(Guid.Parse("0199a0b0-0000-7000-8000-000000000001"), "a.pdf", 10)]);

        var problem = AnswerRules.Check(Upload() with { Required = true }, value, new DateOnly(2026, 11, 26));

        Assert.Null(problem);
    }

    [Fact]
    public void Check_TextForAFileQuestion_IsInvalid()
    {
        var problem = AnswerRules.Check(Upload(), new AnswerValue(Text: "receipt"), new DateOnly(2026, 11, 26));

        Assert.Equal("answer-invalid", problem);
    }

    [Fact]
    public void Answer_StoresTheFiles_AndGivesThemBack()
    {
        var answer = Answer.Create(Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid());
        var value = new AnswerValue(Files: [new AnswerFile(Guid.Parse("0199a0b0-0000-7000-8000-000000000001"), "Beleg.pdf", 1200)]);

        answer.Set(QuestionType.File, value, DateTimeOffset.UnixEpoch);
        var back = answer.ToValue(QuestionType.File);

        Assert.Equal([new AnswerFile(Guid.Parse("0199a0b0-0000-7000-8000-000000000001"), "Beleg.pdf", 1200)], back.Files);
        Assert.False(back.IsEmpty);
    }

    [Fact]
    public void ResponseFile_KeepsOnlyTheNameOfThePath()
    {
        var file = ResponseFile.Create(Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid(), "q1", @"C:\Users\x\Beleg.pdf", "application/pdf", 10, "ab", "t/f", DateTimeOffset.UnixEpoch);

        Assert.Equal("Beleg.pdf", file.OriginalName);
    }
}
