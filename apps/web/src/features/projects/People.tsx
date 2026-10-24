import { useHouseholdLists, useSession } from '@/lib/data';
import { Avatar } from '@/components/Avatar';
import { Chip } from '@/components/Choice';
import { FieldGroup } from '@/components/Field';

/**
 * Who is involved, picked from the household. Someone made inactive since
 * stays on the list while picked, so saving does not drop them.
 */
export function PeoplePicker({
  legend = 'Who’s involved',
  hint,
  value,
  onChange,
  locked = [],
}: {
  legend?: string;
  hint?: string;
  value: string[];
  onChange: (memberIds: string[]) => void;
  /** People who stay picked, such as those on one of the project's steps. */
  locked?: string[];
}) {
  const { member: me } = useSession();
  const lists = useHouseholdLists();
  const shown = lists.members.filter((m) => m.isActive || value.includes(m.id));
  if (shown.length === 0) return null;

  return (
    <FieldGroup legend={legend} hint={hint}>
      <div className="flex flex-wrap gap-2">
        {shown.map((member) => {
          const isLocked = locked.includes(member.id);
          const selected = isLocked || value.includes(member.id);
          return (
            <Chip
              key={member.id}
              selected={selected}
              disabled={isLocked}
              className="pl-1"
              onToggle={() =>
                onChange(
                  value.includes(member.id)
                    ? value.filter((id) => id !== member.id)
                    : [...value, member.id],
                )
              }
            >
              <Avatar member={member} members={lists.members} size="sm" />
              {member.id === me.id ? `${member.displayName} (you)` : member.displayName}
            </Chip>
          );
        })}
      </div>
    </FieldGroup>
  );
}

/** A small row of initials for the people involved, read aloud as their names. */
export function PeopleStack({
  memberIds,
  label = 'Involved',
}: {
  memberIds: string[];
  label?: string;
}) {
  const lists = useHouseholdLists();
  const people = memberIds
    .map((id) => lists.members.find((m) => m.id === id))
    .filter((m) => m !== undefined);
  if (people.length === 0) return null;
  const names = people.map((m) => m.displayName).join(', ');
  return (
    <span className="inline-flex shrink-0 -space-x-1" title={`${label}: ${names}`}>
      {people.map((member) => (
        <Avatar
          key={member.id}
          member={member}
          members={lists.members}
          size="sm"
          className="ring-2 ring-surface"
        />
      ))}
      <span className="sr-only">{`${label}: ${names}`}</span>
    </span>
  );
}
