// SPDX-License-Identifier: AGPL-3.0-only
using Askwerk.Domain.Backups;

namespace Askwerk.Tests.Domain.Backups;

/// <summary>When the next scheduled backup is due (W61, AWK-108), in the installation's time zone.</summary>
public sealed class BackupScheduleTests
{
    private static readonly TimeZoneInfo Vienna = TimeZoneInfo.FindSystemTimeZoneById("Europe/Vienna");

    [Fact]
    public void NextRun_Off_IsNever()
    {
        var schedule = BackupSchedule.CreateDefault();

        Assert.Null(schedule.NextRun(new DateTimeOffset(2026, 12, 9, 10, 0, 0, TimeSpan.Zero), Vienna));
    }

    [Fact]
    public void NextRun_DailyAtThree_IsThreeOClockViennaTimeTomorrowOnceTodaysHasPassed()
    {
        var schedule = Daily(new TimeOnly(3, 0));

        // 10:00 UTC is 11:00 in Vienna (UTC+1 in December): today's 03:00 has passed.
        var next = schedule.NextRun(new DateTimeOffset(2026, 12, 9, 10, 0, 0, TimeSpan.Zero), Vienna);

        Assert.Equal(new DateTimeOffset(2026, 12, 10, 2, 0, 0, TimeSpan.Zero), next);
    }

    [Fact]
    public void NextRun_DailyBeforeTheTime_IsToday()
    {
        var next = Daily(new TimeOnly(3, 0)).NextRun(new DateTimeOffset(2026, 12, 9, 1, 0, 0, TimeSpan.Zero), Vienna);

        Assert.Equal(new DateTimeOffset(2026, 12, 9, 2, 0, 0, TimeSpan.Zero), next);
    }

    [Fact]
    public void NextRun_ExactlyAtTheTime_IsTheNextDay()
    {
        var next = Daily(new TimeOnly(3, 0)).NextRun(new DateTimeOffset(2026, 12, 9, 2, 0, 0, TimeSpan.Zero), Vienna);

        Assert.Equal(new DateTimeOffset(2026, 12, 10, 2, 0, 0, TimeSpan.Zero), next);
    }

    [Fact]
    public void NextRun_WeeklyOnSunday_IsTheComingSunday()
    {
        var schedule = BackupSchedule.CreateDefault();
        schedule.Change("weekly", new TimeOnly(3, 0), DayOfWeek.Sunday, 14, "server", null, 22, null, null, DateTimeOffset.UnixEpoch, null);

        // Wednesday 9 December 2026.
        var next = schedule.NextRun(new DateTimeOffset(2026, 12, 9, 10, 0, 0, TimeSpan.Zero), Vienna);

        Assert.Equal(new DateTimeOffset(2026, 12, 13, 2, 0, 0, TimeSpan.Zero), next);
    }

    [Fact]
    public void NextRun_OverTheSummerTimeChange_KeepsTheLocalTime()
    {
        // Saturday 28 March 2026 at noon; Sunday 29 March Vienna moves to UTC+2.
        var next = Daily(new TimeOnly(4, 0)).NextRun(new DateTimeOffset(2026, 3, 28, 12, 0, 0, TimeSpan.Zero), Vienna);

        Assert.Equal(new DateTimeOffset(2026, 3, 29, 2, 0, 0, TimeSpan.Zero), next);
    }

    [Fact]
    public void Record_DoneAndFailed_SayWhatHappened()
    {
        var now = new DateTimeOffset(2026, 12, 9, 3, 0, 0, TimeSpan.Zero);
        var ok = BackupRecord.Start(Guid.NewGuid(), now, BackupRecord.BySchedule, null, "server", "askwerk-x.askwerk-backup", encrypted: true);
        var bad = BackupRecord.Start(Guid.NewGuid(), now, BackupRecord.ByPerson, Guid.NewGuid(), "sftp", "askwerk-y.askwerk-backup", encrypted: false);

        ok.Done(412, now.AddMinutes(2));
        bad.Failed("sign-in-failed", "Permission denied.", now.AddMinutes(1));

        Assert.Equal((BackupRecord.StatusDone, 412L, (string?)null), (ok.Status, ok.Size, ok.Error));
        Assert.Equal((BackupRecord.StatusFailed, "sign-in-failed", "Permission denied."), (bad.Status, bad.Error, bad.ErrorDetail));
        Assert.Equal(now.AddMinutes(1), bad.FinishedAt);
    }

    private static BackupSchedule Daily(TimeOnly at)
    {
        var schedule = BackupSchedule.CreateDefault();
        schedule.Change("daily", at, DayOfWeek.Sunday, 14, "server", null, 22, null, null, DateTimeOffset.UnixEpoch, null);

        return schedule;
    }
}
