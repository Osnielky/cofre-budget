import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn, Index, CreateDateColumn } from 'typeorm';
import { User } from '../users/user.entity';

/* Ask Cofre spend that is not a chat message — a card-document extraction costs
   EXTRACTION_UNITS. Both allowance counters add `units` to the user-message count
   (AiConversationsService.countUsageSince). */
@Entity('ai_usage_events')
@Index(['userId', 'createdAt'])
export class AiUsageEvent {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user: User;

  @Column()
  userId: string;

  @Column({ type: 'varchar' })
  kind: string;

  @Column({ type: 'integer' })
  units: number;

  @CreateDateColumn()
  createdAt: Date;
}
