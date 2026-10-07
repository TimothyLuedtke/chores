import { Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import type { LiveAction, LiveEntity } from '@chores/shared';

export const DOMAIN_CHANGED = 'domain.changed';

/** Announces that something in a household changed. */
export interface DomainChange {
  householdId: string;
  entity: LiveEntity;
  id: string;
  action: LiveAction;
}

/**
 * Services call this after a transaction commits, never inside one, so a
 * listener never acts on data that rolls back. The live gateway and the
 * Google Calendar sync both listen. Feature modules do not call each other to
 * announce changes.
 */
@Injectable()
export class DomainEvents {
  constructor(private readonly emitter: EventEmitter2) {}

  emit(householdId: string, entity: LiveEntity, id: string, action: LiveAction): void {
    const change: DomainChange = { householdId, entity, id, action };
    this.emitter.emit(DOMAIN_CHANGED, change);
  }
}
