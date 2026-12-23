// SPDX-License-Identifier: AGPL-3.0-only
using System.Globalization;
using Askwerk.Domain.Surveys;
using Askwerk.Domain.Themes;
using MigraDoc.DocumentObjectModel;
using MigraDoc.DocumentObjectModel.Tables;
using MigraDoc.Rendering;
using PdfSharp.Drawing;

namespace Askwerk.Infrastructure.Pdf;

/// <summary>What a survey PDF needs besides the definition and the theme.</summary>
/// <param name="Title">The survey's title as respondents see it, in the language (never the internal title).</param>
/// <param name="Organisation">The organisation's name, for the footer and the document's author.</param>
/// <param name="Link">The survey's online address.</param>
/// <param name="Language">The language to print.</param>
/// <param name="Images">PNG or JPEG bytes by asset id, for the logo, header and question images.</param>
public sealed record SurveyPdfContent(string Title, string Organisation, string Link, string Language, IReadOnlyDictionary<string, byte[]> Images);

/// <summary>
/// A survey as a printable A4 form (AWK-17 step 7, W10 E), drawn with MigraDoc from the survey definition and its
/// theme: tick boxes, scales, lines to write on, tables for matrices, page numbers. Behind this class only, so our own
/// PDF writer can replace PDFsharp/MigraDoc in one place.
/// </summary>
public static class SurveyPdf
{
    /// <summary>The PDF bytes.</summary>
    /// <param name="definition">The survey.</param>
    /// <param name="theme">Its look.</param>
    /// <param name="content">Title, organisation, link, language and images.</param>
    /// <returns>A PDF file.</returns>
    public static byte[] Render(SurveyDefinition definition, ThemeTokens theme, SurveyPdfContent content)
    {
        var renderer = new PdfDocumentRenderer { Document = Compose(definition, theme, content) };
        renderer.RenderDocument();
        using var output = new MemoryStream();
        renderer.PdfDocument.Save(output, false);

        return output.ToArray();
    }

    /// <summary>The document before it is drawn: tests read what it prints from it.</summary>
    /// <param name="definition">The survey.</param>
    /// <param name="theme">Its look.</param>
    /// <param name="content">Title, organisation, link, language and images.</param>
    /// <returns>The MigraDoc document.</returns>
    internal static Document Compose(SurveyDefinition definition, ThemeTokens theme, SurveyPdfContent content)
    {
        ArgumentNullException.ThrowIfNull(definition);
        ArgumentNullException.ThrowIfNull(theme);
        ArgumentNullException.ThrowIfNull(content);
        PdfFonts.Install();
        var german = content.Language == "de";
        string Text(TranslatedText? text) => text is null ? "" : text.TryGetValue(content.Language, out var value) && !string.IsNullOrWhiteSpace(value) ? value : text.TryGetValue(definition.DefaultLanguage, out var fallback) ? fallback : "";

        var document = new Document();
        document.Info.Title = content.Title;
        document.Info.Author = content.Organisation;
        var size = theme.Scale switch { ThemeScale.Xs => 8.5, ThemeScale.S => 9, ThemeScale.L => 11, ThemeScale.Xl => 12, ThemeScale.Xxl => 13.5, _ => 10 };
        var accent = Colour(theme.Colours.Accent, Colors.Black);
        var ink = Colour(theme.Colours.Text, Colors.Black);
        var muted = Colour(theme.Colours.Muted, Colors.Gray);
        var line = Colour(theme.Colours.Line, Colors.LightGray);
        var body = PdfFonts.Usable(theme.Fonts.Body.Family);
        var heading = PdfFonts.Usable(theme.Fonts.Heading.Family);

        var normal = document.Styles[StyleNames.Normal]!;
        normal.Font.Name = body;
        normal.Font.Size = size;
        normal.Font.Color = ink;
        normal.ParagraphFormat.SpaceAfter = Unit.FromPoint(size * 0.6);

        var section = document.AddSection();
        section.PageSetup = document.DefaultPageSetup.Clone();
        section.PageSetup.PageFormat = PageFormat.A4;
        section.PageSetup.TopMargin = Unit.FromCentimeter(1.8);
        section.PageSetup.BottomMargin = Unit.FromCentimeter(2);
        section.PageSetup.LeftMargin = Unit.FromCentimeter(2);
        section.PageSetup.RightMargin = Unit.FromCentimeter(2);
        var width = Unit.FromCentimeter(17);

        var footer = section.Footers.Primary.AddParagraph();
        footer.Format.Font.Size = 8;
        footer.Format.Font.Color = muted;
        footer.Format.TabStops.AddTabStop(width, TabAlignment.Right);
        Write(footer, $"{content.Organisation} · {content.Title}", body);
        footer.AddText($"\t{(german ? "Seite" : "Page")} ");
        footer.AddPageField();
        footer.AddText(german ? " von " : " of ");
        footer.AddNumPagesField();

        // A photo look's main photo stands still above the content (AWK-143).
        var header = definition.HeaderImage?.Asset ?? ThemeHeader.StillOf(theme);

        // A drawn background (W28) prints as a band at the top of page 1; the pages stay white.
        if (theme.Pdf?.Header != PdfHeader.Plain && header is null && theme.Decoration?.Pattern == ThemePattern.Mountains)
        {
            var band = section.AddImage(Base64(PdfScenes.Mountains()));
            band.Width = width;
            band.LockAspectRatio = true;
            section.AddParagraph().Format.SpaceAfter = Unit.FromPoint(4);
        }

        // A plain header for printing (W26) leaves the header image out.
        if (theme.Pdf?.Header != PdfHeader.Plain && header is not null && content.Images.TryGetValue(header, out var headerBytes))
        {
            Fit(section.AddImage(Base64(headerBytes)), headerBytes, width, Unit.FromCentimeter(9));
            section.AddParagraph().Format.SpaceAfter = Unit.FromPoint(4);
        }

        if (theme.Logo?.Asset is { } logo && content.Images.TryGetValue(logo, out var logoBytes))
        {
            Fit(section.AddImage(Base64(logoBytes)), logoBytes, width, Unit.FromCentimeter(1), tall: true);
        }

        var title = Write(section.AddParagraph(), content.Title, heading);
        title.Format.Font.Name = heading;
        title.Format.Font.Size = size * 2;
        title.Format.Font.Bold = true;
        title.Format.SpaceBefore = Unit.FromPoint(8);

        if (definition.Welcome?.Enabled != false && Text(definition.Welcome?.Text) is { Length: > 0 } welcome)
        {
            Write(section.AddParagraph(), welcome, body);
        }

        // The online line beside a QR code of the link, so a printed copy can still be answered on a phone.
        var onlineTable = section.AddTable();
        onlineTable.AddColumn(width - Unit.FromCentimeter(2.8));
        onlineTable.AddColumn(Unit.FromCentimeter(2.8));
        var onlineRow = onlineTable.AddRow();
        onlineRow.VerticalAlignment = VerticalAlignment.Center;
        var online = onlineRow.Cells[0].AddParagraph();
        online.Format.Font.Color = muted;
        online.AddText(german ? "Bitte ankreuzen. Online: " : "Please tick. Online: ");
        Write(online, content.Link, body, new Font { Color = accent });
        var qr = onlineRow.Cells[1].AddImage(Base64(QrCode.Png(content.Link)));
        qr.Width = Unit.FromCentimeter(2.6);
        qr.LockAspectRatio = true;
        onlineRow.Cells[1].Format.Alignment = ParagraphAlignment.Right;
        section.AddParagraph().Format.SpaceAfter = Unit.FromPoint(size * 0.8);

        var number = 0;

        // Logic in words (AWK-31, W19): a paper reader follows the rules the runner applies.
        void Rule(string sentence)
        {
            var rule = Write(section.AddParagraph(), sentence, body);
            rule.Format.Font.Color = muted;
            rule.Format.Font.Italic = true;
            rule.Format.KeepWithNext = true;
        }

        // Conditions name a question as the reader sees it (AWK-100): by its number, or by its text when unnumbered.
        var numbered = theme.Pdf?.Numbered != false;
        // The privacy notice is not a question and takes no number (AWK-101).
        var numbers = SurveyQuestions.Of(definition)
            .Select((question, index) => (question.Id, Number: index + 1))
            .ToDictionary(pair => pair.Id, pair => pair.Number);
        string Name(Question question) => numbered && numbers.TryGetValue(question.Id, out var shown)
            ? (german ? $"Frage {shown}" : $"question {shown}")
            : (german ? $"„{Text(question.Text)}“" : $"“{Text(question.Text)}”");
        string Words(LogicGroup group) => LogicSentences.Of(group, definition, Text, german, Name);

        foreach (var page in definition.Pages)
        {
            if (Text(page.Title) is { Length: > 0 } pageTitle)
            {
                var pageHeading = Write(section.AddParagraph(), pageTitle.ToUpper(CultureInfo.InvariantCulture), body);
                pageHeading.Format.Font.Size = size * 0.85;
                pageHeading.Format.Font.Bold = true;
                pageHeading.Format.Font.Color = muted;
                pageHeading.Format.SpaceBefore = Unit.FromPoint(size);
                pageHeading.Format.Borders.Bottom.Color = line;
                pageHeading.Format.Borders.Bottom.Width = 0.75;
            }

            if (page.ShowWhen is { Conditions.Count: > 0 } pageRule)
            {
                Rule(german ? $"Diese Seite nur, wenn {Words(pageRule)}." : $"This page only when {Words(pageRule)}.");
            }

            foreach (var question in page.Questions)
            {
                switch (question.Type)
                {
                    case QuestionType.TextBlock:
                        var textBlock = Write(section.AddParagraph(), Text(question.Text), body);

                        // Tinted text blocks (W28) print on a light tint with the accent edge, as on the web.
                        if (theme.Components?.TextBlock?.Style == TextBlockStyle.Tinted)
                        {
                            textBlock.Format.Shading.Color = Colour("#f7f2ec", Colors.WhiteSmoke);
                            textBlock.Format.Borders.Left.Color = accent;
                            textBlock.Format.Borders.Left.Width = Unit.FromPoint(2.5);
                            textBlock.Format.Borders.DistanceFromLeft = Unit.FromPoint(6);
                            textBlock.Format.LeftIndent = Unit.FromPoint(8);
                            textBlock.Format.SpaceBefore = Unit.FromPoint(size * 0.6);
                            textBlock.Format.SpaceAfter = Unit.FromPoint(size * 0.6);
                        }

                        continue;
                    case QuestionType.Image:
                        if (question.Image?.Asset is { } block && content.Images.TryGetValue(block, out var blockBytes))
                        {
                            // A tall picture is scaled to fit the page (AWK-100), never past the footer.
                            Fit(section.AddImage(Base64(blockBytes)), blockBytes, question.Image.Size switch { ImageWidth.Small => width * 0.3, ImageWidth.Half => width * 0.5, ImageWidth.Wide => width * 0.8, _ => width }, Unit.FromCentimeter(20));
                        }

                        if (Text(question.Text) is { Length: > 0 } caption)
                        {
                            var captionText = Write(section.AddParagraph(), caption, body);
                            captionText.Format.Font.Color = muted;
                        }

                        continue;
                    case QuestionType.Privacy:
                        Notice(section, question, Text, german, heading, body, size, line);
                        continue;
                }

                number++;
                var heading2 = section.AddParagraph();
                heading2.Format.KeepWithNext = true;
                heading2.Format.SpaceBefore = Unit.FromPoint(size * 0.8);
                if (numbered)
                {
                    heading2.AddFormattedText($"{number}  ", new Font { Bold = true, Color = accent });
                }

                Write(heading2, Text(question.Text) + (question.Required ? " *" : ""), heading, new Font { Bold = true, Name = heading });

                if (question.ShowWhen is { Conditions.Count: > 0 } questionRule)
                {
                    Rule(german ? $"Nur beantworten, wenn {Words(questionRule)}." : $"Answer only when {Words(questionRule)}.");
                }

                if (Text(question.Help) is { Length: > 0 } help)
                {
                    var helpText = Write(section.AddParagraph(), help, body);
                    helpText.Format.Font.Color = muted;
                    helpText.Format.KeepWithNext = true;
                }

                if (question.Image?.Asset is { } picture && content.Images.TryGetValue(picture, out var pictureBytes))
                {
                    Fit(section.AddImage(Base64(pictureBytes)), pictureBytes, width * 0.5, Unit.FromCentimeter(10));
                }

                Answers(section, question, Text, german, width, line, size, content.Images, body);
            }

            if (page.After is { } after && (after.End == true || after.GoTo is not null))
            {
                var when = after.When is { Conditions.Count: > 0 } afterRule ? Words(afterRule) : null;
                var target = definition.Pages.ToList().FindIndex(each => each.Id == after.GoTo);
                var targetName = target < 0 ? "" : Text(definition.Pages[target].Title) is { Length: > 0 } named ? named : (german ? $"Seite {target + 1}" : $"page {target + 1}");

                Rule(after.End == true
                    ? (german ? (when is null ? "Die Umfrage endet hier." : $"Die Umfrage endet hier, wenn {when}.") : (when is null ? "The survey ends here." : $"The survey ends here when {when}."))
                    : (german ? (when is null ? $"Weiter mit „{targetName}“." : $"Weiter mit „{targetName}“, wenn {when}.") : (when is null ? $"Continue with “{targetName}”." : $"Continue with “{targetName}” when {when}.")));
            }
        }

        return document;
    }

    /// <summary>
    /// A privacy notice (AWK-101): its heading and the notice, paragraph by paragraph, as written (placeholders print as
    /// they are: the PDF is a working copy); "Must agree" and "May agree to contact" add a box to tick "I agree".
    /// </summary>
    private static void Notice(Section section, Question question, Func<TranslatedText?, string> text, bool german, string heading, string body, double size, Color line)
    {
        var title = Write(section.AddParagraph(), text(question.Text), heading, new Font { Bold = true, Name = heading });
        title.Format.KeepWithNext = true;
        title.Format.SpaceBefore = Unit.FromPoint(size * 0.8);

        foreach (var paragraph in text(question.Notice).Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
        {
            Write(section.AddParagraph(), paragraph, body);
        }

        if (question.Privacy?.Mode is PrivacyMode.Required or PrivacyMode.Contact)
        {
            var agree = text(question.Privacy.Agree) is { Length: > 0 } label ? label : (german ? "Ich stimme zu" : "I agree");
            Tick(section, agree, line, size, body, null, false);
        }
    }

    /// <summary>The place to answer, drawn for paper: boxes to tick, a scale, lines or a table.</summary>
    private static void Answers(Section section, Question question, Func<TranslatedText?, string> text, bool german, Unit width, Color line, double size, IReadOnlyDictionary<string, byte[]> images, string family)
    {
        void Tick(string label, byte[]? picture = null, bool pictureColumn = false) => SurveyPdf.Tick(section, label, line, size, family, picture, pictureColumn);

        switch (question.Type)
        {
            case QuestionType.SingleChoice or QuestionType.MultipleChoice or QuestionType.Dropdown:
                // When some options have a picture, all labels start at the same place (AWK-100).
                var pictures = (question.Options ?? []).Any(option => option.Image?.Asset is { } shown && images.ContainsKey(shown));

                foreach (var option in question.Options ?? [])
                {
                    Tick(text(option.Label), option.Image?.Asset is { } asset && images.TryGetValue(asset, out var picture) ? picture : null, pictures);
                }

                if (question.Other is { } other)
                {
                    Tick($"{text(other.Label)} ____________________", pictureColumn: pictures);
                }

                break;
            case QuestionType.YesNo:
                Tick(text(question.Yes?.Label) is { Length: > 0 } yes ? yes : german ? "Ja" : "Yes");
                Tick(text(question.No?.Label) is { Length: > 0 } no ? no : german ? "Nein" : "No");
                break;
            case QuestionType.Rating or QuestionType.Nps or QuestionType.Slider:
                var (min, max) = question.Type == QuestionType.Nps ? (0, 10) : (question.Scale?.Min ?? 1, question.Scale?.Max ?? 5);
                var step = question.Type == QuestionType.Slider ? Math.Max(1, question.Scale?.Step ?? 1) : 1;
                var values = Enumerable.Range(0, ((max - min) / step) + 1).Select(index => min + (index * step)).ToList();

                if (values.Count > 11)
                {
                    WriteIn(section, line, 1, $"{min} – {max}");
                    break;
                }

                Scale(section, values, line, width, size, text(question.Scale?.MinLabel), text(question.Scale?.MaxLabel), family);
                break;
            case QuestionType.Matrix:
                Matrix(section, question, text, line, width, size, family);
                break;
            case QuestionType.Ranking:
                foreach (var option in question.Options ?? [])
                {
                    Tick(text(option.Label));
                }

                var hint = section.AddParagraph(german ? "Bitte nummerieren: 1 = am wichtigsten." : "Please number them: 1 = most important.");
                hint.Format.Font.Size = size * 0.8;
                break;
            case QuestionType.LongText:
                WriteIn(section, line, 3, null);
                break;
            case QuestionType.File:
                // Files cannot be attached on paper (AWK-102): an empty box for whatever goes with the page.
                var box = section.AddTable();
                box.Borders.Color = line;
                box.Borders.Width = 0.75;
                box.AddColumn(width);
                box.AddRow().Height = Unit.FromCentimeter(2.5);
                section.AddParagraph().Format.SpaceAfter = Unit.FromPoint(2);
                break;
            default:
                WriteIn(section, line, 1, null);
                break;
        }
    }

    private static void Tick(Section section, string label, Color line, double size, string family, byte[]? picture, bool pictureColumn)
    {
        // A square box to tick, then the label: a table keeps them on one line. A picture choice (W31) puts its
        // picture between them, with room around it.
        var box = Unit.FromPoint(size * 1.25);
        var table = section.AddTable();
        table.Borders.Visible = false;
        table.AddColumn(Unit.FromPoint(box.Point + (size * 0.8)));

        if (pictureColumn)
        {
            table.AddColumn(Unit.FromCentimeter(2.4));
        }

        table.AddColumn(Unit.FromCentimeter(pictureColumn ? 12.6 : 15));
        var row = table.AddRow();
        row.TopPadding = Unit.FromPoint(picture is null ? size * 0.15 : 6);
        row.BottomPadding = Unit.FromPoint(picture is null ? 0 : 6);
        row.VerticalAlignment = VerticalAlignment.Center;
        var square = row.Cells[0].AddTextFrame();
        square.Width = box;
        square.Height = box;
        square.LineFormat.Color = line;
        square.LineFormat.Width = 0.75;

        if (picture is not null)
        {
            Fit(row.Cells[1].AddImage(Base64(picture)), picture, Unit.FromCentimeter(2), Unit.FromCentimeter(3));
        }

        Write(row.Cells[pictureColumn ? 2 : 1].AddParagraph(), label, family);
    }

    private static void Scale(Section section, List<int> values, Color line, Unit width, double size, string minLabel, string maxLabel, string family)
    {
        var table = section.AddTable();
        table.Borders.Color = line;
        table.Borders.Width = 0.75;
        var cell = Unit.FromPoint(Math.Min(width.Point / values.Count, 48));

        foreach (var _ in values)
        {
            table.AddColumn(cell);
        }

        var row = table.AddRow();
        row.Height = Unit.FromPoint(size * 2.4);
        row.VerticalAlignment = VerticalAlignment.Center;

        for (var index = 0; index < values.Count; index++)
        {
            var paragraph = row.Cells[index].AddParagraph(values[index].ToString(CultureInfo.InvariantCulture));
            paragraph.Format.Alignment = ParagraphAlignment.Center;
        }

        if ((minLabel.Length == 0 && maxLabel.Length == 0) || values.Count < 2)
        {
            return;
        }

        // The end labels sit under the first and the last box, on the same page as the boxes (AWK-100).
        row.KeepWith = 1;
        var ends = table.AddRow();
        ends.Borders.Left.Visible = false;
        ends.Borders.Right.Visible = false;
        ends.Borders.Bottom.Visible = false;
        ends.Format.Font.Size = size * 0.8;
        var half = Math.Max(1, values.Count / 2);
        ends.Cells[0].MergeRight = half - 1;
        ends.Cells[half].MergeRight = values.Count - half - 1;
        Write(ends.Cells[0].AddParagraph(), minLabel, family);
        Write(ends.Cells[half].AddParagraph(), maxLabel, family).Format.Alignment = ParagraphAlignment.Right;
    }

    private static void Matrix(Section section, Question question, Func<TranslatedText?, string> text, Color line, Unit width, double size, string family)
    {
        var options = question.Options ?? [];
        var table = section.AddTable();
        table.Borders.Color = line;
        table.Borders.Width = 0.5;
        var first = Unit.FromPoint(width.Point * 0.4);
        table.AddColumn(first);

        foreach (var _ in options)
        {
            table.AddColumn(Unit.FromPoint((width.Point - first.Point) / Math.Max(1, options.Count)));
        }

        var head = table.AddRow();
        head.HeadingFormat = true;
        head.Format.Font.Size = size * 0.85;
        head.Format.Font.Bold = true;

        for (var index = 0; index < options.Count; index++)
        {
            Write(head.Cells[index + 1].AddParagraph(), text(options[index].Label), family).Format.Alignment = ParagraphAlignment.Center;
        }

        foreach (var matrixRow in question.Rows ?? [])
        {
            var row = table.AddRow();
            row.Height = Unit.FromPoint(size * 2);
            row.VerticalAlignment = VerticalAlignment.Center;
            Write(row.Cells[0].AddParagraph(), text(matrixRow.Label), family);
        }
    }

    private static void WriteIn(Section section, Color line, int lines, string? hint)
    {
        for (var index = 0; index < lines; index++)
        {
            var paragraph = section.AddParagraph(index == 0 && hint is not null ? hint : " ");
            paragraph.Format.SpaceBefore = Unit.FromPoint(10);
            paragraph.Format.Borders.Bottom.Color = line;
            paragraph.Format.Borders.Bottom.Width = 0.75;
        }
    }

    private static Color Colour(string? hex, Color fallback) =>
        hex is { Length: 7 } && hex[0] == '#' && uint.TryParse(hex[1..], NumberStyles.HexNumber, CultureInfo.InvariantCulture, out var rgb)
            ? new Color((byte)(rgb >> 16), (byte)(rgb >> 8), (byte)rgb)
            : fallback;

    private static string Base64(byte[] image) => "base64:" + Convert.ToBase64String(image);

    /// <summary>
    /// Adds text in runs (AWK-100): letters the Latin font file lacks (ć, ž, Ł …) go in the family's Latin Extended
    /// face, so nothing prints as an empty box.
    /// </summary>
    private static Paragraph Write(Paragraph paragraph, string text, string family, Font? font = null)
    {
        foreach (var (run, extended) in PdfFonts.Runs(text))
        {
            if (!extended)
            {
                if (font is null)
                {
                    paragraph.AddText(run);
                }
                else
                {
                    paragraph.AddFormattedText(run, font.Clone());
                }

                continue;
            }

            var face = font?.Clone() ?? new Font();
            face.Name = PdfFonts.Extended(family);
            paragraph.AddFormattedText(run, face);
        }

        return paragraph;
    }

    /// <summary>
    /// Sizes a picture to the width, or smaller so it is never taller than the height (AWK-100): a tall picture stays
    /// on its page. tall: the height is the size to show, and the width only the most it may take.
    /// </summary>
    private static void Fit(MigraDoc.DocumentObjectModel.Shapes.Image image, byte[] bytes, Unit width, Unit height, bool tall = false)
    {
        image.LockAspectRatio = true;
        var ratio = Ratio(bytes);

        if (ratio <= 0)
        {
            if (tall)
            {
                image.Height = height;
            }
            else
            {
                image.Width = width;
            }

            return;
        }

        if (tall ? height.Point / ratio <= width.Point : width.Point * ratio > height.Point)
        {
            image.Height = height;
        }
        else
        {
            image.Width = width;
        }
    }

    /// <summary>Height over width of a PNG or JPEG; 0 when it cannot be told.</summary>
    private static double Ratio(byte[] bytes)
    {
        try
        {
            using var measured = XImage.FromStream(new MemoryStream(bytes));

            return measured.PixelWidth > 0 ? (double)measured.PixelHeight / measured.PixelWidth : 0;
        }
        catch (InvalidOperationException)
        {
            return 0;
        }
        catch (ArgumentException)
        {
            return 0;
        }
    }
}
