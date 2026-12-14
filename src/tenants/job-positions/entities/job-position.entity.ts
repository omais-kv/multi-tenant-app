import {
    Column,
    CreateDateColumn,
    Entity,
    JoinColumn,
    JoinTable,
    ManyToMany,
    ManyToOne,
    PrimaryGeneratedColumn,
    UpdateDateColumn,
} from 'typeorm';
import {Permission} from '../../permission/entities';
import {Department} from '../../departments/entities';

@Entity('job_positions')
export class JobPosition {
    @PrimaryGeneratedColumn()
    id: number;

    @Column({length: 100, unique: true})
    name: string;

    @Column('text', {nullable: true})
    description: string | null;

    /** Optional department this job position belongs to (Departments module). */
    @Column({name: 'department_id', type: 'int', nullable: true})
    departmentId: number | null;

    /** RESTRICT keeps a department from being deleted while job positions still use it. */
    @ManyToOne(() => Department, {nullable: true, onDelete: 'RESTRICT'})
    @JoinColumn({name: 'department_id'})
    department: Department | null;

    @ManyToMany(() => Permission)
    @JoinTable({
        name: 'job_position_permissions',
        joinColumn: {name: 'job_position_id', referencedColumnName: 'id'},
        inverseJoinColumn: {name: 'permission_id', referencedColumnName: 'id'},
    })
    permissions: Permission[];

    @CreateDateColumn()
    createdAt: Date;

    @UpdateDateColumn()
    updatedAt: Date;
}
