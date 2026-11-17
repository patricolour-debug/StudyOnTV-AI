import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AppException } from '../../common/errors/app.exception.js';
import { ErrorCode } from '../../common/errors/error-codes.js';
import { ParentAuthGuard } from '../auth/auth.guard.js';
import { FamilyAccessGuard } from '../families/family-access.guard.js';
import { RequireFamilyPermission } from '../families/family-access.decorator.js';
import type { RequestWithFamily } from '../families/interfaces/request-with-family.interface.js';
import { ChildrenService } from './children.service.js';
import { ChildrenQueryDto } from './dto/children-query.dto.js';
import { CreateChildDto } from './dto/create-child.dto.js';
import { UpdateChildDto } from './dto/update-child.dto.js';
import type { ChildRecord } from './interfaces/child.interface.js';

interface ChildResponse {
  id: string;
  nickname: string;
  grade: string;
  status: string;
  created_at: string;
  updated_at: string;
}

interface ChildListResponse {
  children: ChildResponse[];
}

@Controller('children')
@UseGuards(ParentAuthGuard)
export class ChildrenController {
  constructor(private readonly children: ChildrenService) {}

  @Post()
  @UseGuards(FamilyAccessGuard)
  @RequireFamilyPermission('family:manage_content')
  @HttpCode(HttpStatus.CREATED)
  async create(
    @Body() dto: CreateChildDto,
    @Req() request: RequestWithFamily,
  ): Promise<ChildResponse> {
    const child = await this.children.createChild(
      this.familyId(request),
      dto.nickname,
      dto.grade,
    );
    return this.toResponse(child);
  }

  @Get()
  @UseGuards(FamilyAccessGuard)
  @RequireFamilyPermission('family:read')
  async list(
    @Query() query: ChildrenQueryDto,
    @Req() request: RequestWithFamily,
  ): Promise<ChildListResponse> {
    const children = await this.children.listChildren(
      this.familyId(request),
      query.include_inactive ?? false,
    );
    return { children: children.map((child) => this.toResponse(child)) };
  }

  @Get(':id')
  @UseGuards(FamilyAccessGuard)
  @RequireFamilyPermission('family:read')
  async get(
    @Param('id') id: string,
    @Req() request: RequestWithFamily,
  ): Promise<ChildResponse> {
    return this.toResponse(
      await this.children.getChild(this.familyId(request), id),
    );
  }

  @Patch(':id')
  @UseGuards(FamilyAccessGuard)
  @RequireFamilyPermission('family:manage_content')
  async update(
    @Param('id') id: string,
    @Body() dto: UpdateChildDto,
    @Req() request: RequestWithFamily,
  ): Promise<ChildResponse> {
    return this.toResponse(
      await this.children.updateChild(this.familyId(request), id, dto),
    );
  }

  private familyId(request: RequestWithFamily): string {
    const familyId = request.familyContext?.family.id;
    if (!familyId) {
      throw new AppException(
        HttpStatus.UNAUTHORIZED,
        ErrorCode.UNAUTHORIZED,
        '未认证或凭证无效',
      );
    }
    return familyId;
  }

  private toResponse(child: ChildRecord): ChildResponse {
    return {
      id: child.id,
      nickname: child.nickname,
      grade: child.grade,
      status: child.status,
      created_at: child.createdAt.toISOString(),
      updated_at: child.updatedAt.toISOString(),
    };
  }
}
