import {
  announcementForMatch,
  SKILL_PLEDGE_KIND,
  type SkillMatch,
  type VolunteerDiscoveryRecord,
} from '@commonality/sdk/volunteer-discovery'

export function recordLabel(record: VolunteerDiscoveryRecord): string {
  return record.kind === SKILL_PLEDGE_KIND ? 'Offered' : 'Asked for'
}

export function matchSummary(match: SkillMatch): string {
  const offered = match.pledges.length
  const asked = match.requests.length
  return `${asked} ${asked === 1 ? 'skill request' : 'skill requests'} for ${match.skill}, ${offered} ${offered === 1 ? 'skill pledge' : 'skill pledges'} in your network`
}

export function copyableAnnouncement(match: SkillMatch): string {
  return announcementForMatch(match)
}
