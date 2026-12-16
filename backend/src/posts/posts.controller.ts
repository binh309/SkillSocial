import {
    Controller,
    Post,
    Get,
    Delete,
    Body,
    Headers,
    Param,
    Query,
    HttpCode,
    HttpStatus,
    UseInterceptors,
    UploadedFiles,
} from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import 'multer';
import { PostsService } from './posts.service.ts';
import { MAX_VIDEO_SIZE_BYTES } from './media.service.ts';
import { SearchHistoryService } from './search-history.service.ts';
import {
    AddPostDto,
    GetPostDto,
    EditPostDto,
    GetListPostsDto,
    CheckNewItemDto,
    GetSavedSearchDto,
    SearchPostsDto,
    DelSavedSearchDto,
    GetCommentDto,
    LikePostDto,
    ReportPostDto,
    SetCommentDto,
    RegradePostDto,
    GetListReportsDto,
} from './posts.dto.ts';
import { ApiResponse } from '../common/dto/api-response.dto.ts';
import { Roles } from '../common/decorators/roles.decorator.ts';
import { UserRole } from '@prisma/client';

@Controller()
export class PostsController {
    constructor(
        private readonly postsService: PostsService,
        private readonly searchHistoryService: SearchHistoryService,
    ) {}

    @Roles(UserRole.HV, UserRole.GV)
    @Post('add_post')
    @HttpCode(HttpStatus.OK)
    @UseInterceptors(
        FileFieldsInterceptor(
            [
                { name: 'left_video', maxCount: 1 },
                { name: 'right_video', maxCount: 1 },
            ],
            {
                limits: {
                    fileSize: MAX_VIDEO_SIZE_BYTES,
                    files: 2,
                },
            },
        ),
    )
    async addPost(
        @Body() body: AddPostDto,
        @UploadedFiles()
        files: {
            left_video?: Express.Multer.File[];
            right_video?: Express.Multer.File[];
        },
    ) {
        const result = await this.postsService.addPost(
            body.token,
            files.left_video?.[0],
            files.right_video?.[0],
            body.described,
            body.device_slave,
            body.course_id,
            body.exercise_id,
            body.device_master,
            body.reference_post_id,
            body.exercise_tag,
        );
        return ApiResponse.success(result);
    }

    @Roles(UserRole.HV, UserRole.GV, UserRole.ADMIN)
    @Post('get_post')
    @HttpCode(HttpStatus.OK)
    async getPost(@Body() body: GetPostDto) {
        const result = await this.postsService.getPost(body.token, body.id, body.user_id);
        return ApiResponse.success(result);
    }

    @Roles(UserRole.HV)
    @Post('edit_post')
    @HttpCode(HttpStatus.OK)
    @UseInterceptors(
        FileFieldsInterceptor(
            [
                { name: 'left_video', maxCount: 1 },
                { name: 'right_video', maxCount: 1 },
            ],
            {
                limits: {
                    fileSize: MAX_VIDEO_SIZE_BYTES,
                    files: 2,
                },
            },
        ),
    )
    async editPost(
        @Body() body: EditPostDto,
        @UploadedFiles()
        files: {
            left_video?: Express.Multer.File[];
            right_video?: Express.Multer.File[];
        },
    ) {
        const result = await this.postsService.editPost(
            body.token,
            body.id,
            body.described,
            body.video_indices,
            files.left_video?.[0],
            files.right_video?.[0],
        );
        return ApiResponse.success(result);
    }

    @Roles(UserRole.HV, UserRole.ADMIN)
    @Delete('delete_post/:id')
    @HttpCode(HttpStatus.OK)
    async deletePost(
        @Param('id') postId: string,
        @Headers('x-user-token') headerToken?: string,
        @Query('token') queryToken?: string,
        @Body('token') bodyToken?: string,
    ) {
        const token = headerToken || queryToken || bodyToken || '';
        const result = await this.postsService.deletePost(token, postId);
        return ApiResponse.success(result);
    }

    @Roles(UserRole.HV, UserRole.GV, UserRole.ADMIN)
    @Get('get_post/:id')
    @HttpCode(HttpStatus.OK)
    async getPostLegacy(
        @Param('id') postId: string,
        @Headers('x-user-token') headerToken?: string,
        @Query('token') queryToken?: string,
    ) {
        const token = headerToken || queryToken || '';
        const result = await this.postsService.getPost(token, postId);
        return ApiResponse.success(result);
    }

    @Roles(UserRole.HV, UserRole.GV, UserRole.ADMIN)
    @Post('get_list_posts')
    @HttpCode(HttpStatus.OK)
    async getListPosts(@Body() body: GetListPostsDto) {
        const result = await this.postsService.getListPosts(
            body.token,
            body.category_id,
            body.last_id,
            body.index,
            body.count,
            body.user_id,
        );
        return ApiResponse.success(result);
    }

    @Roles(UserRole.HV, UserRole.GV, UserRole.ADMIN)
    @Post('check_new_item')
    @HttpCode(HttpStatus.OK)
    async checkNewItem(@Body() body: CheckNewItemDto) {
        const result = await this.postsService.checkNewItem(body.last_id, body.category_id);
        return ApiResponse.success(result);
    }

    @Roles(UserRole.HV, UserRole.GV, UserRole.ADMIN)
    @Post('search')
    @HttpCode(HttpStatus.OK)
    async search(@Body() body: SearchPostsDto) {
        const result = await this.postsService.searchPosts(
            body.token,
            body.keyword,
            body.category_id,
            body.duration_min,
            body.duration_max,
            body.user_id,
            body.index,
            body.count,
        );
        return ApiResponse.success(result);
    }

    @Roles(UserRole.HV, UserRole.GV, UserRole.ADMIN)
    @Post('get_saved_search')
    @HttpCode(HttpStatus.OK)
    async getSavedSearch(@Body() body: GetSavedSearchDto) {
        const result = await this.searchHistoryService.getSavedSearch(
            body.token,
            body.index,
            body.count,
            body.user_id,
        );
        return ApiResponse.success(result);
    }

    @Roles(UserRole.HV, UserRole.GV, UserRole.ADMIN)
    @Post('del_saved_search')
    @HttpCode(HttpStatus.OK)
    async delSavedSearch(@Body() body: DelSavedSearchDto) {
        const result = await this.searchHistoryService.delSavedSearch(
            body.token,
            body.search_id,
            body.all,
        );
        return ApiResponse.success(result);
    }

    @Roles(UserRole.HV, UserRole.GV, UserRole.ADMIN)
    @Post('get_comment')
    @HttpCode(HttpStatus.OK)
    async getComment(@Body() body: GetCommentDto) {
        const result = await this.postsService.getComment(
            body.token,
            body.id,
            parseInt(body.index),
            parseInt(body.count),
            body.user_id,
        );
        return ApiResponse.success(result);
    }

    @Roles(UserRole.HV, UserRole.GV, UserRole.ADMIN)
    @Post('like_post')
    @HttpCode(HttpStatus.OK)
    async likePost(@Body() body: LikePostDto) {
        const result = await this.postsService.likePost(body.token, body.id);
        return ApiResponse.success(result);
    }

    @Roles(UserRole.HV, UserRole.GV, UserRole.ADMIN)
    @Post('report_post')
    @HttpCode(HttpStatus.OK)
    async reportPost(@Body() body: ReportPostDto) {
        const result = await this.postsService.reportPost(
            body.token,
            body.id,
            body.subject,
            body.details,
        );
        return ApiResponse.success(result);
    }

    @Roles(UserRole.HV, UserRole.GV, UserRole.ADMIN)
    @Post('set_comment')
    @HttpCode(HttpStatus.OK)
    async setComment(@Body() body: SetCommentDto) {
        const result = await this.postsService.setComment(
            body.token,
            body.id,
            parseInt(body.index),
            parseInt(body.count),
            body.comment,
            body.score,
            body.detail_mistakes,
        );
        return ApiResponse.success(result);
    }

    @Roles(UserRole.HV, UserRole.GV, UserRole.ADMIN)
    @Post('regrade_post')
    @HttpCode(HttpStatus.OK)
    async regradePost(@Body() body: RegradePostDto) {
        const result = await this.postsService.regradePost(body.token, body.id);
        return ApiResponse.success(result);
    }

    @Roles(UserRole.ADMIN)
    @Post('get_list_reports')
    @HttpCode(HttpStatus.OK)
    async getListReports(@Body() body: GetListReportsDto) {
        const result = await this.postsService.getListReports(body.token, body.index, body.count);
        return ApiResponse.success(result);
    }
}
