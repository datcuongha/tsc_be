import { PartialType } from '@nestjs/mapped-types';
import { CreateSyncNaDto } from './create-sync-na.dto';

export class UpdateSyncNaDto extends PartialType(CreateSyncNaDto) {}
