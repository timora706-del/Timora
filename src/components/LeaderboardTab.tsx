import { useEffect, useState } from 'react'
import { useLang } from '../lib/lang'
import { useAuth } from '../lib/auth'
import {
  createLeaderboardEntry,
  deleteLeaderboardEntry,
  getOwnerPoints,
  listLeaderboardEntries,
  todayStr,
  updateLeaderboardEntry,
  weekStartStr,
  type LeaderboardEntry,
  type OwnerPoints,
} from '../lib/data'
import {
  BADGES,
  isBadgeUnlocked,
  pointsIntoLevel,
  pointsToNextLevel,
} from '../lib/points'

// Leaderboard — Phase 4. The owner's points are computed live from real
// data (tasks, focus sessions, lessons, hobbies); manual competitors are
// stored in `leaderboard_entries`. Social people join the board in the
// Social phase. Star of the Week is the week's top earner — only the owner
// has dated activity, so the star is the owner when she earned points
// this week; competitors' points are totals they entered.

interface BoardRow {
  key: string
  name: string
  emoji: string
  points: number
  isOwner: boolean
  isCreator: boolean
  entryId?: number
}

const MEDALS = ['🥇', '🥈', '🥉']

export default function LeaderboardTab({ userId }: { userId: string }) {
  const { t } = useLang()
  const { profile } = useAuth()
  const [ownerPoints, setOwnerPoints] = useState<OwnerPoints | null>(null)
  const [entries, setEntries] = useState<LeaderboardEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [emoji, setEmoji] = useState('')
  const [points, setPoints] = useState('')
  const [busy, setBusy] = useState(false)
  const [editingId, setEditingId] = useState<number | null>(null)
  const [editPoints, setEditPoints] = useState('')
  const [deletingId, setDeletingId] = useState<number | null>(null)

  async function load(): Promise<void> {
    setLoading(true)
    setError(false)
    try {
      const [op, list] = await Promise.all([
        getOwnerPoints(userId),
        listLeaderboardEntries(userId),
      ])
      setOwnerPoints(op)
      setEntries(list)
    } catch {
      setError(true)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId])

  if (loading) {
    return (
      <div className="card">
        <p>{t('common.loading')}</p>
      </div>
    )
  }
  if (error || !ownerPoints) {
    return (
      <div className="card">
        <h2>{t('tabs.leaderboard')}</h2>
        <p>{t('leaderboard.loadError')}</p>
        <button type="button" className="btn" onClick={() => void load()}>
          {t('common.retry')}
        </button>
      </div>
    )
  }

  const ownerName = profile?.display_name ?? t('leaderboard.you')
  const ownerInitials = ownerName
    .split(' ')
    .map((w) => w[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase()
  const rows: BoardRow[] = [
    {
      key: 'owner',
      name: ownerName,
      emoji: ownerInitials,
      points: ownerPoints.points,
      isOwner: true,
      isCreator: profile?.is_creator ?? false,
    },
    ...entries.map((e) => ({
      key: `entry-${e.id}`,
      name: e.name,
      emoji: e.emoji ?? '👤',
      points: e.points,
      isOwner: false,
      isCreator: false,
      entryId: e.id,
    })),
  ].sort((a, b) => b.points - a.points)

  const nextLevel = pointsToNextLevel(ownerPoints.points)
  const weekStart = weekStartStr(todayStr())
  const hasStar = ownerPoints.weeklyPoints > 0

  async function handleAdd(): Promise<void> {
    const trimmed = name.trim()
    if (!trimmed) {
      setFormError(t('leaderboard.nameRequired'))
      return
    }
    if (
      entries.some((e) => e.name.toLowerCase() === trimmed.toLowerCase()) ||
      trimmed.toLowerCase() === ownerName.toLowerCase()
    ) {
      setFormError(t('leaderboard.duplicateName'))
      return
    }
    setBusy(true)
    setFormError(null)
    try {
      const created = await createLeaderboardEntry(
        userId,
        trimmed,
        emoji.trim() || null,
        Number(points) || 0,
      )
      setEntries((prev) => [...prev, created])
      setName('')
      setEmoji('')
      setPoints('')
    } catch {
      setFormError(t('common.saveError'))
    } finally {
      setBusy(false)
    }
  }

  async function handleEditPoints(entryId: number): Promise<void> {
    const value = Number(editPoints)
    if (!Number.isFinite(value) || value < 0) return
    setBusy(true)
    try {
      const updated = await updateLeaderboardEntry(entryId, { points: value })
      setEntries((prev) => prev.map((e) => (e.id === entryId ? updated : e)))
      setEditingId(null)
    } catch {
      setFormError(t('common.saveError'))
    } finally {
      setBusy(false)
    }
  }

  async function handleDelete(entryId: number): Promise<void> {
    setBusy(true)
    try {
      await deleteLeaderboardEntry(entryId)
      setEntries((prev) => prev.filter((e) => e.id !== entryId))
      setDeletingId(null)
    } catch {
      setFormError(t('common.saveError'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="leaderboard">
      <div className="card">
        <h2>{t('leaderboard.myPoints')}</h2>
        <div className="lb-points">{ownerPoints.points}</div>
        <p>
          {t('leaderboard.level')} {ownerPoints.level}
          {nextLevel === null
            ? ` — ${t('leaderboard.maxLevel')}`
            : ` — ${nextLevel} ${t('leaderboard.pointsToNext')}`}
        </p>
        <div
          className="lb-progress"
          role="progressbar"
          aria-valuenow={pointsIntoLevel(ownerPoints.points)}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            className="lb-progress-fill"
            style={{ width: `${pointsIntoLevel(ownerPoints.points)}%` }}
          />
        </div>
        <p>
          {t('leaderboard.weeklyPoints')}: {ownerPoints.weeklyPoints}
        </p>
      </div>

      <div className={`card lb-star ${hasStar ? '' : 'lb-star-empty'}`}>
        <h2>⭐ {t('leaderboard.starOfWeek')}</h2>
        {hasStar ? (
          <div className="lb-certificate">
            <div className="lb-certificate-title">
              {t('leaderboard.starCertificate')}
            </div>
            <div className="lb-certificate-name">{ownerName}</div>
            <p>
              {weekStart} · {ownerPoints.weeklyPoints}{' '}
              {t('leaderboard.weeklyPoints')}
            </p>
          </div>
        ) : (
          <p>{t('leaderboard.noStarYet')}</p>
        )}
      </div>

      <div className="card">
        <h2>🏆 {t('leaderboard.ranking')}</h2>
        <div className="lb-podium">
          {rows.slice(0, 3).map((row, i) => (
            <div key={row.key} className={`lb-podium-spot lb-place-${i + 1}`}>
              <div className="lb-medal">{MEDALS[i]}</div>
              <div className="lb-podium-emoji">{row.emoji}</div>
              <div className="lb-podium-name">
                {row.name}
                {row.isCreator && <span className="verified-check"> ✓</span>}
              </div>
              <div className="lb-podium-points">{row.points}</div>
            </div>
          ))}
        </div>
        <div className="lb-list">
          {rows.map((row, i) => (
            <div
              key={row.key}
              className={`lb-row ${row.isOwner ? 'lb-row-owner' : ''}`}
            >
              <span className="lb-rank">{i + 1}</span>
              <span className="lb-row-emoji">{row.emoji}</span>
              <span className="lb-row-name">
                {row.name}
                {row.isOwner && ` (${t('leaderboard.you')})`}
                {row.isCreator && <span className="verified-check"> ✓</span>}
              </span>
              <span className="lb-row-points">{row.points}</span>
              {!row.isOwner && row.entryId !== undefined && (
                <span className="lb-row-actions">
                  {editingId === row.entryId ? (
                    <>
                      <input
                        className="text-input lb-points-input"
                        type="number"
                        min={0}
                        value={editPoints}
                        onChange={(e) => setEditPoints(e.target.value)}
                        aria-label={t('leaderboard.editPoints')}
                      />
                      <button
                        type="button"
                        className="btn lb-small-btn"
                        disabled={busy}
                        onClick={() => void handleEditPoints(row.entryId as number)}
                      >
                        {t('common.save')}
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="link-btn"
                      onClick={() => {
                        setEditingId(row.entryId as number)
                        setEditPoints(String(row.points))
                      }}
                    >
                      {t('leaderboard.editPoints')}
                    </button>
                  )}
                  {deletingId === row.entryId ? (
                    <button
                      type="button"
                      className="link-btn lb-danger"
                      disabled={busy}
                      onClick={() => void handleDelete(row.entryId as number)}
                    >
                      {t('leaderboard.confirmDelete')}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="link-btn lb-danger"
                      onClick={() => setDeletingId(row.entryId as number)}
                    >
                      {t('leaderboard.delete')}
                    </button>
                  )}
                </span>
              )}
            </div>
          ))}
        </div>
      </div>

      <div className="card">
        <h2>{t('leaderboard.addCompetitor')}</h2>
        {formError && <div className="error-box">{formError}</div>}
        <div className="field">
          <input
            className="text-input"
            type="text"
            value={name}
            maxLength={60}
            placeholder={t('leaderboard.competitorName')}
            aria-label={t('leaderboard.competitorName')}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <div className="field">
          <input
            className="text-input"
            type="text"
            value={emoji}
            maxLength={4}
            placeholder={t('leaderboard.competitorEmoji')}
            aria-label={t('leaderboard.competitorEmoji')}
            onChange={(e) => setEmoji(e.target.value)}
          />
        </div>
        <div className="field">
          <input
            className="text-input"
            type="number"
            min={0}
            value={points}
            placeholder={t('leaderboard.competitorPoints')}
            aria-label={t('leaderboard.competitorPoints')}
            onChange={(e) => setPoints(e.target.value)}
          />
        </div>
        <button
          type="button"
          className="btn"
          disabled={busy || !name.trim()}
          onClick={() => void handleAdd()}
        >
          {t('leaderboard.add')}
        </button>
      </div>

      <div className="card">
        <h2>🎖️ {t('leaderboard.badges')}</h2>
        <div className="lb-badges">
          {BADGES.map((b) => {
            const unlocked = isBadgeUnlocked(
              b,
              ownerPoints.counts,
              ownerPoints.points,
              ownerPoints.level,
            )
            return (
              <div
                key={b.id}
                className={`lb-badge ${unlocked ? '' : 'lb-badge-locked'}`}
              >
                <div className="lb-badge-icon">{unlocked ? '🏅' : '🔒'}</div>
                <div className="lb-badge-name">
                  {t(`badges.${b.id}.name`)}
                </div>
                <div className="lb-badge-desc">
                  {t(`badges.${b.id}.desc`)}
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
