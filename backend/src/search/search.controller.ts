import { Controller, Post } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { SearchService } from './search.service.ts';
import { Roles } from '../common/decorators/roles.decorator.ts';

@Roles(UserRole.ADMIN)
@Controller('search')
export class SearchController {
    constructor(private readonly searchService: SearchService) {}

    @Post('sync-all')
    async syncAll() {
        return this.searchService.syncAll();
    }
}
