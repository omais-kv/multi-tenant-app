import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

@Entity('departments')
export class Department {
  @PrimaryGeneratedColumn()
  id!: number;

  /** Department Name (form-builder system field `name`). Unique per tenant (case-insensitive check in the service). */
  @Column({ name: 'name', type: 'varchar', length: 150, unique: true })
  name!: string;

  /** Optional Description (form-builder system field `description`, textarea). Null when not set. */
  @Column({ name: 'description', type: 'text', nullable: true })
  description!: string | null;

  /** Active flag (form-builder system field `is_active`). Departments are active unless switched off. */
  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive!: boolean;

  @Column({ name: 'created_by', type: 'int', nullable: true })
  createdBy!: number | null;

  @Column({ name: 'updated_by', type: 'int', nullable: true })
  updatedBy!: number | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;
}
