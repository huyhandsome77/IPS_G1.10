// Narrow positive probes are useful before global completeness is available.
import {requireMetadataSession,type MetadataSession} from './maintenance-metadata.repository';
export async function positiveEndBlocker(value:MetadataSession){const session=requireMetadataSession(value);await session.assertCurrent();
  if(await session.inProgress()){await session.assertCurrent();return 'IN_PROGRESS' as const;}
  if(await session.dueOpen()){await session.assertCurrent();return 'OUTSTANDING_OBLIGATION' as const;}return null;
}
