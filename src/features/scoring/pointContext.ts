import type { PointContext } from '../../types';

/** The context ("In attacco" / "In difesa") is offered only for rallies of more than 1 shot: an ace or a double fault
 *  has none. */
export const contextAllowed = (shotCount: number) => shotCount > 1;

/** Label of the tag shown on the outcome buttons while a chip is on. */
export const contextTag = (context: PointContext) => context === 'attack' ? 'ATTACCO' : 'DIFESA';
