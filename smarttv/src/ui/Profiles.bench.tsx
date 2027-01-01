/** Benches of "Who's watching?" and its editor. */
import type { Benches } from '../workbench'
import { ProfilesScreen } from './Profiles'

export const benches: Benches = {
  /** #bench/profiles: the picker. */
  profiles: () => <ProfilesScreen onClose={null} onPicked={() => {}} />,
  /** #bench/profiles-manage: the picker on "Manage profiles". */
  'profiles-manage': () => <ProfilesScreen onClose={null} onPicked={() => {}} start="manage" />,
}
