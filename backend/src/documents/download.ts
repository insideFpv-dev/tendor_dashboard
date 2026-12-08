import { ForbiddenException } from '@nestjs/common';

/** Saving a file needs "Download files"; without it the file can only be previewed (brief feedback, Dec 2026). */
export function assertCanDownload(user: { permissions: string[] }, download: boolean) {
  if (download && !user.permissions.includes('act_download.view')) {
    throw new ForbiddenException('You can preview this file but not download it. Ask Admin for "Download files".');
  }
}
