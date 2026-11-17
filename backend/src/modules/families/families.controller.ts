import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AppException } from '../../common/errors/app.exception.js';
import { ErrorCode } from '../../common/errors/error-codes.js';
import { ParentAuthGuard } from '../auth/auth.guard.js';
import type { RequestWithAuth } from '../auth/interfaces/request-with-auth.interface.js';
import { CurrentFamilyQueryDto } from './dto/current-family-query.dto.js';
import { CreateFamilyDto } from './dto/create-family.dto.js';
import { FamilyAccessGuard } from './family-access.guard.js';
import {
  FamilyAccessOptional,
  RequireFamilyPermission,
} from './family-access.decorator.js';
import { FamiliesService } from './families.service.js';

interface CreateFamilyResponse {
  id: string;
  name: string;
  status: 'active';
  role: 'owner';
  created_at: string;
}

interface CurrentFamiliesResponse {
  families: Array<{
    id: string;
    name: string;
    role: string;
    joined_at: string;
  }>;
  selected_family: {
    id: string;
    name: string;
    status: string;
    role: string;
    joined_at: string;
    created_at: string;
  } | null;
}

@Controller('families')
@UseGuards(ParentAuthGuard)
export class FamiliesController {
  constructor(private readonly families: FamiliesService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async create(
    @Body() dto: CreateFamilyDto,
    @Req() request: RequestWithAuth,
  ): Promise<CreateFamilyResponse> {
    const result = await this.families.createFamily(
      this.requireUserId(request),
      dto.name,
    );

    return {
      id: result.family.id,
      name: result.family.name,
      status: result.family.status,
      role: result.member.role,
      created_at: result.family.createdAt.toISOString(),
    };
  }

  @Get('current')
  @UseGuards(FamilyAccessGuard)
  @FamilyAccessOptional()
  @RequireFamilyPermission('family:read')
  async current(
    @Query() query: CurrentFamilyQueryDto,
    @Req() request: RequestWithAuth,
  ): Promise<CurrentFamiliesResponse> {
    const result = await this.families.getCurrentFamilies(
      this.requireUserId(request),
      query.family_id,
    );

    return {
      families: result.families.map((family) => ({
        id: family.id,
        name: family.name,
        role: family.role,
        joined_at: family.joinedAt.toISOString(),
      })),
      selected_family: result.selectedFamily
        ? {
            id: result.selectedFamily.id,
            name: result.selectedFamily.name,
            status: result.selectedFamily.status,
            role: result.selectedFamily.role,
            joined_at: result.selectedFamily.joinedAt.toISOString(),
            created_at: result.selectedFamily.createdAt.toISOString(),
          }
        : null,
    };
  }

  private requireUserId(request: RequestWithAuth): string {
    if (!request.auth) {
      throw new AppException(
        HttpStatus.UNAUTHORIZED,
        ErrorCode.UNAUTHORIZED,
        '未认证或凭证无效',
      );
    }
    return request.auth.userId;
  }
}
