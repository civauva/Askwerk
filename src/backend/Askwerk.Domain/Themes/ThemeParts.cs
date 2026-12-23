// SPDX-License-Identifier: AGPL-3.0-only
namespace Askwerk.Domain.Themes;

/// <summary>Finer settings of each part of a page (W26). Every field is optional; unset ones follow the main settings.</summary>
/// <param name="Question">Question texts.</param>
/// <param name="Choices">Single and multiple choice.</param>
/// <param name="Buttons">Back, Next and Send.</param>
/// <param name="TextFields">Text, number and date fields.</param>
/// <param name="Rating">Rating and scale steps.</param>
/// <param name="Slider">The slider.</param>
/// <param name="Matrix">The matrix.</param>
/// <param name="Progress">The progress indicator.</param>
/// <param name="Messages">Error messages.</param>
/// <param name="TextBlock">Text blocks between the questions (W28).</param>
public sealed record ThemeComponents(
    QuestionLook? Question = null,
    ChoicesLook? Choices = null,
    ButtonsLook? Buttons = null,
    TextFieldsLook? TextFields = null,
    RatingLook? Rating = null,
    SliderLook? Slider = null,
    MatrixLook? Matrix = null,
    ProgressLook? Progress = null,
    MessagesLook? Messages = null,
    TextBlockLook? TextBlock = null);

/// <summary>Text blocks between the questions (W28).</summary>
/// <param name="Style">On a lighter tint with an accent edge, or plain text.</param>
public sealed record TextBlockLook(TextBlockStyle? Style = null);

/// <summary>Question texts.</summary>
/// <param name="Size">Size of the question text.</param>
/// <param name="Font">Heading or body font.</param>
/// <param name="Numbered">Number the questions.</param>
/// <param name="Numbers">A badge before the text, or large in the margin (AWK-143).</param>
/// <param name="Case">As written, or small spaced capitals (AWK-143).</param>
/// <param name="Layout">Stacked, or the question left of its answers (AWK-143).</param>
public sealed record QuestionLook(ThemeScale? Size = null, LookFont? Font = null, bool? Numbered = null, QuestionNumbers? Numbers = null, QuestionCase? Case = null, QuestionLayout? Layout = null);

/// <summary>Single and multiple choice; the style is <see cref="ThemeTokens.Controls"/>.</summary>
/// <param name="Columns">One column, two, or as many as fit.</param>
/// <param name="Selected">How a chosen answer shows.</param>
/// <param name="Marker">Round or check marker, or none.</param>
/// <param name="Other">The "Other" field inside its option or below it.</param>
/// <param name="Keys">The keyboard number, a filled badge, or a letter badge (AWK-143).</param>
/// <param name="Colours">Each answer a colour of the finish palette (AWK-143).</param>
/// <param name="MarkerEnd">The mark after the label (AWK-143).</param>
/// <param name="Accent">The chosen answer's own colour, its text black or white (AWK-143).</param>
public sealed record ChoicesLook(ChoiceColumns? Columns = null, SelectedStyle? Selected = null, ChoiceMarker? Marker = null, OtherPlacement? Other = null, ChoiceKeys? Keys = null, AnswerColours? Colours = null, bool? MarkerEnd = null, string? Accent = null);

/// <summary>Answer colours (AWK-143).</summary>
public enum AnswerColours
{
    /// <summary>The look's own.</summary>
    Plain,

    /// <summary>Each answer a colour of the palette.</summary>
    Palette,
}

/// <summary>Scale colours (AWK-143).</summary>
public enum ScaleColours
{
    /// <summary>The look's own.</summary>
    Plain,

    /// <summary>Red to green.</summary>
    Rainbow,
}

/// <summary>How chosen answers are marked (AWK-143).</summary>
public enum MarkStyle
{
    /// <summary>As drawn.</summary>
    Plain,

    /// <summary>By hand: a pen circle and tick.</summary>
    Hand,
}

/// <summary>The button's shape (AWK-143).</summary>
public enum ButtonShape
{
    /// <summary>As the corners say.</summary>
    Normal,

    /// <summary>A circle.</summary>
    Circle,
}

/// <summary>Back, Next and Send; the style is <see cref="ThemeTokens.Buttons"/>.</summary>
/// <param name="Width">Natural, wide or full width.</param>
/// <param name="Align">Back left and Next right, both at the end, or centred.</param>
public sealed record ButtonsLook(ButtonWidth? Width = null, ButtonAlign? Align = null);

/// <summary>Text, number and date fields.</summary>
/// <param name="Style">Boxes, underlined or filled.</param>
public sealed record TextFieldsLook(FieldStyle? Style = null);

/// <summary>Rating and scale steps.</summary>
/// <param name="Size">Size of the steps.</param>
/// <param name="Selected">How the chosen step shows.</param>
/// <param name="Style">Boxes, a line, joined segments or beads (AWK-143).</param>
/// <param name="Accent">A second colour for the chosen step (AWK-143).</param>
/// <param name="Colours">The look's own, or red to green (AWK-143).</param>
public sealed record RatingLook(ThemeScale? Size = null, SelectedStyle? Selected = null, RatingStyle? Style = null, string? Accent = null, ScaleColours? Colours = null);

/// <summary>The slider.</summary>
/// <param name="Track">Thin or thick track.</param>
/// <param name="Thumb">Round or square handle.</param>
public sealed record SliderLook(SliderTrack? Track = null, SliderThumb? Thumb = null);

/// <summary>The matrix.</summary>
/// <param name="Stripes">Every other row tinted.</param>
/// <param name="Header">Plain or tinted column heads.</param>
public sealed record MatrixLook(bool? Stripes = null, MatrixHeader? Header = null);

/// <summary>The progress indicator; the style is <see cref="ThemeTokens.Progress"/>.</summary>
/// <param name="Label">Show "Page 2 of 4".</param>
/// <param name="Position">Above the questions or below them.</param>
public sealed record ProgressLook(bool? Label = null, ProgressPosition? Position = null);

/// <summary>Error messages.</summary>
/// <param name="Error">The error colour, "#rrggbb".</param>
/// <param name="Style">A box or a bar at the side.</param>
public sealed record MessagesLook(string? Error = null, MessageStyle? Style = null);

/// <summary>Header, welcome, question and end pages (W26).</summary>
/// <param name="Header">The bar with logo and language.</param>
/// <param name="Welcome">The welcome page.</param>
/// <param name="Questions">Pages with questions.</param>
/// <param name="End">Thank-you, closed and other messages.</param>
/// <param name="Title">Where the survey's title and the page show on question pages (W28).</param>
public sealed record ThemePages(HeaderLook? Header = null, WelcomeLook? Welcome = null, QuestionPagesLook? Questions = null, PageLook? End = null, TitlePlace? Title = null);

/// <summary>The bar with logo and language.</summary>
/// <param name="Show">Show the bar.</param>
/// <param name="Organisation">Show the organisation's name.</param>
/// <param name="LogoSize">Size of the logo.</param>
public sealed record HeaderLook(bool? Show = null, bool? Organisation = null, ThemeScale? LogoSize = null);

/// <summary>A page with a title and text.</summary>
/// <param name="Layout">Left, centred, or on an accent band.</param>
public sealed record PageLook(PageLayout? Layout = null);

/// <summary>The welcome page (W26, W55).</summary>
/// <param name="Layout">Left, centred, or on an accent band.</param>
/// <param name="Style">How the page is built; card when not given.</param>
public sealed record WelcomeLook(PageLayout? Layout = null, WelcomeStyle? Style = null);

/// <summary>How the welcome page is built (W55, AWK-87); email and PDF show each as the header picture with title and text.</summary>
public enum WelcomeStyle
{
    /// <summary>Title and text on the page, as before.</summary>
    Card,

    /// <summary>The header picture on one half, the text on the other; question pages keep a strip of it.</summary>
    Split,

    /// <summary>The text over the header picture on a dark gradient; question pages sit under a strip of it.</summary>
    Cover,

    /// <summary>A ticket card on stripes of the accent colour, the key figures below.</summary>
    Ticket,

    /// <summary>A letter on the accent colour, its first key figure as a stamp.</summary>
    Letter,
}

/// <summary>Pages with questions.</summary>
/// <param name="Width">Narrow, normal or wide column.</param>
/// <param name="Cards">Each question on its own card.</param>
/// <param name="Panel">The content on a solid surface, or a frosted one over the background (W28).</param>
/// <param name="TitleSize">The page title's size (AWK-143).</param>
/// <param name="Flow">Pages, or a conversation: one question at a time as a chat (AWK-143).</param>
public sealed record QuestionPagesLook(PageWidth? Width = null, bool? Cards = null, PanelStyle? Panel = null, ThemeScale? TitleSize = null, QuestionFlow? Flow = null);

/// <summary>A pattern drawn from the colours (W26).</summary>
/// <param name="Pattern">Which pattern.</param>
public sealed record ThemeDecoration(ThemePattern Pattern);

/// <summary>How invitation emails follow the look (W26).</summary>
/// <param name="Header">Logo, an accent band, or plain.</param>
public sealed record ThemeEmail(EmailHeader? Header = null);

/// <summary>How the PDF follows the look (W26).</summary>
/// <param name="Header">The look's header, or plain for printing.</param>
/// <param name="Numbered">Number the questions.</param>
public sealed record ThemePdf(PdfHeader? Header = null, bool? Numbered = null);

/// <summary>Heading or body font.</summary>
public enum LookFont
{
    /// <summary>The heading font.</summary>
    Heading,

    /// <summary>The body font.</summary>
    Body,
}

/// <summary>Columns of choices.</summary>
public enum ChoiceColumns
{
    /// <summary>One column.</summary>
    One,

    /// <summary>Two columns on wide screens.</summary>
    Two,

    /// <summary>As many as fit.</summary>
    Auto,
}

/// <summary>How a chosen answer shows.</summary>
public enum SelectedStyle
{
    /// <summary>Accent border and tint.</summary>
    Accent,

    /// <summary>Text-coloured border.</summary>
    Text,

    /// <summary>Filled with the accent.</summary>
    Fill,
}

/// <summary>The marker of a choice.</summary>
public enum ChoiceMarker
{
    /// <summary>Round (single) and square (multiple) as usual.</summary>
    Round,

    /// <summary>A check mark.</summary>
    Check,

    /// <summary>No marker; the option itself shows the choice.</summary>
    None,

    /// <summary>Brackets ( ) and [x], as on a command line (AWK-143).</summary>
    Brackets,

    /// <summary>A symbol before each answer (AWK-143).</summary>
    Symbol,
}

/// <summary>Where the "Other" field sits.</summary>
public enum OtherPlacement
{
    /// <summary>Inside its option.</summary>
    Inside,

    /// <summary>Below its option, full width.</summary>
    Below,
}

/// <summary>Button width.</summary>
public enum ButtonWidth
{
    /// <summary>As wide as the text.</summary>
    Auto,

    /// <summary>Wide.</summary>
    Wide,

    /// <summary>Full width.</summary>
    Full,
}

/// <summary>Where the buttons sit.</summary>
public enum ButtonAlign
{
    /// <summary>Back left, Next right.</summary>
    Split,

    /// <summary>Both at the end.</summary>
    End,

    /// <summary>Centred.</summary>
    Centre,
}

/// <summary>Look of text fields.</summary>
public enum FieldStyle
{
    /// <summary>Boxes.</summary>
    Boxes,

    /// <summary>A line underneath.</summary>
    Underline,

    /// <summary>A tinted fill.</summary>
    Filled,
}

/// <summary>Slider track.</summary>
public enum SliderTrack
{
    /// <summary>Thin.</summary>
    Thin,

    /// <summary>Thick.</summary>
    Thick,
}

/// <summary>Slider handle.</summary>
public enum SliderThumb
{
    /// <summary>Round.</summary>
    Round,

    /// <summary>Square.</summary>
    Square,
}

/// <summary>Matrix column heads.</summary>
public enum MatrixHeader
{
    /// <summary>Plain.</summary>
    Plain,

    /// <summary>Tinted.</summary>
    Tinted,
}

/// <summary>Where the progress shows.</summary>
public enum ProgressPosition
{
    /// <summary>Above the questions.</summary>
    Top,

    /// <summary>Below the questions.</summary>
    Bottom,
}

/// <summary>How error messages show.</summary>
public enum MessageStyle
{
    /// <summary>A box.</summary>
    Box,

    /// <summary>A bar at the side.</summary>
    Bar,
}

/// <summary>Layout of a page with a title and text.</summary>
public enum PageLayout
{
    /// <summary>Left-aligned.</summary>
    Left,

    /// <summary>Centred.</summary>
    Centre,

    /// <summary>On an accent band.</summary>
    Band,
}

/// <summary>Width of the question column.</summary>
public enum PageWidth
{
    /// <summary>Narrow.</summary>
    Narrow,

    /// <summary>Normal.</summary>
    Normal,

    /// <summary>Wide.</summary>
    Wide,
}

/// <summary>A pattern drawn from the colours.</summary>
public enum ThemePattern
{
    /// <summary>No pattern.</summary>
    None,

    /// <summary>Coloured dots of several sizes.</summary>
    Confetti,

    /// <summary>A dot grid.</summary>
    Dots,

    /// <summary>A line grid.</summary>
    Grid,

    /// <summary>Soft waves.</summary>
    Waves,

    /// <summary>Rolling hills under a sky.</summary>
    Hills,

    /// <summary>Diagonal stripes.</summary>
    Stripes,

    /// <summary>A mountain landscape at dawn behind the whole page (W28).</summary>
    Mountains,

    /// <summary>Ruled paper with a margin line behind the whole page (AWK-143).</summary>
    Ruled,

    /// <summary>A glowing grid floor behind the whole page (AWK-143).</summary>
    Floor,

    /// <summary>Soft colour clouds behind the whole page (AWK-143).</summary>
    Clouds,

    /// <summary>Sunset stripes behind the page's head (AWK-143).</summary>
    Sunset,

    /// <summary>Circle, square and triangle behind the page's head (AWK-143).</summary>
    Shapes,

    /// <summary>A cork board behind the whole page (AWK-143).</summary>
    Cork,
}

/// <summary>Text blocks (W28).</summary>
public enum TextBlockStyle
{
    /// <summary>On a lighter tint with an accent edge.</summary>
    Tinted,

    /// <summary>Plain text.</summary>
    Plain,
}

/// <summary>Where the content sits (W28).</summary>
public enum PanelStyle
{
    /// <summary>On the surface colour.</summary>
    Solid,

    /// <summary>On the surface at 90 % over the background, blurred.</summary>
    Frosted,

    /// <summary>A sheet rising over the header picture (AWK-143).</summary>
    Sheet,
}

/// <summary>How the questions come (AWK-143).</summary>
public enum QuestionFlow
{
    /// <summary>Page by page, as the survey is built.</summary>
    Pages,

    /// <summary>One question at a time as a chat; earlier answers stay as replies.</summary>
    Conversation,
}

/// <summary>Where the survey's title shows on question pages (W28).</summary>
public enum TitlePlace
{
    /// <summary>Inside the panel, as the progress label.</summary>
    Panel,

    /// <summary>Above the panel, over the background picture.</summary>
    OverPicture,
}

/// <summary>Light or dark.</summary>
public enum ThemeMode
{
    /// <summary>Always the colours.</summary>
    Light,

    /// <summary>Always the dark colours.</summary>
    Dark,

    /// <summary>The device's choice.</summary>
    Auto,
}

/// <summary>Header of invitation emails.</summary>
public enum EmailHeader
{
    /// <summary>The logo.</summary>
    Logo,

    /// <summary>An accent band with the logo.</summary>
    Band,

    /// <summary>Plain.</summary>
    Plain,
}

/// <summary>Header of the PDF.</summary>
public enum PdfHeader
{
    /// <summary>Logo and header image as on the web.</summary>
    Full,

    /// <summary>Plain, for printing.</summary>
    Plain,
}

/// <summary>Finishing touches (AWK-143); unset ones keep the main look. Twin of ThemeFinish in theme.ts.</summary>
/// <param name="Outline">Thin or bold outlines on answers and fields.</param>
/// <param name="Shadow">None, or a hard offset shadow under answers and buttons.</param>
/// <param name="Frame">A thin frame around the page.</param>
/// <param name="Align">Content from the start, or centred.</param>
/// <param name="Band">The survey's title on a band of the accent colour.</param>
/// <param name="Glow">Headings and the chosen answer light up.</param>
/// <param name="Gradient">A second accent the accent runs to.</param>
/// <param name="Palette">Colours in turn, for answers and question numbers.</param>
/// <param name="Marks">Chosen answers marked as drawn, or by hand.</param>
/// <param name="Window">The page in a window with a title bar.</param>
/// <param name="Strip">The questions on a narrow paper strip.</param>
/// <param name="HeadingShadow">A hard shadow under headings.</param>
/// <param name="Tilt">The chosen answer tilts and lifts.</param>
/// <param name="Button">The button's shape.</param>
/// <param name="PageLabel">The page's place in other words, with {page} and {pages}.</param>
/// <param name="Tape">The questions on a sheet held with tape.</param>
public sealed record ThemeFinish(
    OutlineWeight? Outline = null,
    FinishShadow? Shadow = null,
    bool? Frame = null,
    ContentAlign? Align = null,
    bool? Band = null,
    bool? Glow = null,
    string? Gradient = null,
    IReadOnlyList<string>? Palette = null,
    MarkStyle? Marks = null,
    bool? Window = null,
    bool? Strip = null,
    bool? HeadingShadow = null,
    bool? Tilt = null,
    ButtonShape? Button = null,
    Askwerk.Domain.Surveys.TranslatedText? PageLabel = null,
    bool? Tape = null);

/// <summary>Photos in a look (AWK-143): motion, effects and frames that work with any picture.</summary>
/// <param name="Pictures">More pictures, at most five: one for each page in turn.</param>
/// <param name="Motion">None, a slow pan, a slow push-in, or parallax while scrolling.</param>
/// <param name="Speed">Slow or normal.</param>
/// <param name="Effect">None, a dark veil, or duotone in the accent and the background colour.</param>
/// <param name="Grain">Film grain over the picture.</param>
/// <param name="Leak">Warm light leaking in from the side.</param>
/// <param name="Frame">Widescreen bars, a masthead, or prints pinned on the page.</param>
/// <param name="Letters">The picture inside the headings' letters.</param>
/// <param name="Tiles">Answers with pictures in colour, or grey until chosen.</param>
/// <param name="Score">The chosen score filled with the picture.</param>
public sealed record ThemePhoto(
    IReadOnlyList<ThemeImage>? Pictures = null,
    PhotoMotion? Motion = null,
    PhotoSpeed? Speed = null,
    PhotoEffect? Effect = null,
    bool? Grain = null,
    bool? Leak = null,
    PhotoFrame? Frame = null,
    bool? Letters = null,
    PhotoTiles? Tiles = null,
    bool? Score = null);

/// <summary>How a look's picture moves (AWK-143).</summary>
public enum PhotoMotion
{
    /// <summary>Still.</summary>
    None,

    /// <summary>A slow pan sideways.</summary>
    Drift,

    /// <summary>A slow push-in.</summary>
    Zoom,

    /// <summary>Slower than the page when scrolling.</summary>
    Parallax,
}

/// <summary>How fast a picture moves (AWK-143).</summary>
public enum PhotoSpeed
{
    /// <summary>Slow.</summary>
    Slow,

    /// <summary>Normal.</summary>
    Normal,
}

/// <summary>An effect on a look's picture (AWK-143).</summary>
public enum PhotoEffect
{
    /// <summary>As taken.</summary>
    None,

    /// <summary>Under a dark veil.</summary>
    Darken,

    /// <summary>In the accent and the background colour.</summary>
    Duotone,
}

/// <summary>How a look's header picture is framed (AWK-143).</summary>
public enum PhotoFrame
{
    /// <summary>As it is.</summary>
    None,

    /// <summary>Black bars, the title over the picture.</summary>
    Widescreen,

    /// <summary>The title huge over the picture.</summary>
    Masthead,

    /// <summary>The pictures pinned on the page as prints.</summary>
    Prints,
}

/// <summary>Answers with pictures (AWK-143).</summary>
public enum PhotoTiles
{
    /// <summary>In colour.</summary>
    Colour,

    /// <summary>In grey until chosen.</summary>
    Grey,
}

/// <summary>Where a question's number shows (AWK-143).</summary>
public enum QuestionNumbers
{
    /// <summary>A round badge before the text.</summary>
    Badge,

    /// <summary>Large, in the margin.</summary>
    Margin,

    /// <summary>In coloured squares, the palette in turn (AWK-143).</summary>
    Squares,

    /// <summary>A "?" prompt, as on a command line (AWK-143).</summary>
    Prompt,
}

/// <summary>How a question's text is set (AWK-143).</summary>
public enum QuestionCase
{
    /// <summary>As written.</summary>
    Normal,

    /// <summary>Small spaced capitals.</summary>
    Spaced,

    /// <summary>Capitals (AWK-143).</summary>
    Upper,
}

/// <summary>The key beside each choice (AWK-143).</summary>
public enum ChoiceKeys
{
    /// <summary>The keyboard number at the end.</summary>
    Plain,

    /// <summary>A filled badge in front.</summary>
    Badge,

    /// <summary>A letter badge in front.</summary>
    Letters,

    /// <summary>A small italic letter in front.</summary>
    SmallLetters,
}

/// <summary>A question and its answers (AWK-143).</summary>
public enum QuestionLayout
{
    /// <summary>The answers under the question.</summary>
    Stacked,

    /// <summary>The question left of its answers.</summary>
    Side,
}

/// <summary>How a rating scale is drawn (AWK-143).</summary>
public enum RatingStyle
{
    /// <summary>Separate boxes.</summary>
    Boxes,

    /// <summary>Numbers on a line, the chosen one circled.</summary>
    Line,

    /// <summary>Joined segments.</summary>
    Segments,

    /// <summary>Beads on a thread.</summary>
    Beads,

    /// <summary>Round steps (AWK-143).</summary>
    Circles,

    /// <summary>Plain numbers, the chosen one reversed (AWK-143).</summary>
    Plain,
}

/// <summary>Outline weight (AWK-143).</summary>
public enum OutlineWeight
{
    /// <summary>Thin.</summary>
    Thin,

    /// <summary>Bold.</summary>
    Bold,
}

/// <summary>Shadow under answers and buttons (AWK-143).</summary>
public enum FinishShadow
{
    /// <summary>None.</summary>
    None,

    /// <summary>A hard offset shadow.</summary>
    Hard,
}

/// <summary>Content alignment (AWK-143).</summary>
public enum ContentAlign
{
    /// <summary>From the start.</summary>
    Start,

    /// <summary>Centred.</summary>
    Centre,
}
