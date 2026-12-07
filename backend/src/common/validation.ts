import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, Matches, MaxLength } from 'class-validator';
import { applyDecorators } from '@nestjs/common';
import { INDIAN_PHONE, normalisePhone, PERSON_NAME, PLACE } from './input-rules';

/**
 * Shared input rules (audit item A3): checked by the API whatever the form sends.
 */

export const IsIndianPhone = () =>
  applyDecorators(
    Transform(({ value }) => normalisePhone(value)),
    IsString(),
    Matches(INDIAN_PHONE, { message: '$property must be a 10-digit Indian mobile number' }),
  );

const trim = Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));

/** A required piece of text: trimmed, not empty. */
export const RequiredText = (max = 200) =>
  applyDecorators(trim, IsString(), IsNotEmpty({ message: '$property is required' }), MaxLength(max));

/** A person's name: letters only, at least 2. */
export const PersonName = () =>
  applyDecorators(
    trim, IsString(), MaxLength(80),
    Matches(PERSON_NAME, { message: '$property must be a name (letters only)' }),
  );

/** A place: needs at least 3 letters, so a phone number can't be typed into a venue. */
export const PlaceText = () =>
  applyDecorators(
    trim, IsString(), MaxLength(300),
    Matches(PLACE, { message: '$property must be a place name, not a number' }),
  );
