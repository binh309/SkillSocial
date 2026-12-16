import 'multer';
export interface Author {
    id: string;
    name: string;
    avatar: string;
    online?: string;
    role?: string;
}

export interface PostResponse {
    id: string;
    is_blocked: string;
    described?: string;
    created?: string;
    modified?: string;
    like?: string;
    comment?: string;
    is_liked?: string;
    video?: { url: string; thumb: string; side?: 'left' | 'right' }[];
    left_video?: string | null;
    right_video?: string | null;
    author?: Author;
    exercise_id?: string;
    edited_times?: string;
    lecturer?: { id: string; name: string; avatar: string };
    time_series_poses?: any[];
    reference_pose?: {
        status: string;
        pose3d_url: string;
        report_html_url: string | null;
        report_zip_url: string | null;
    } | null;
    ai_result?: {
        job_id: string;
        job_type: string;
        status: string;
        stage: string;
        progress: number;
        score: number | null;
        summary_comment: string | null;
        has_report_html: boolean;
        has_report_zip: boolean;
    } | null;
}

export interface IPostQuery {
    getPost(token: string, postId: string, user_id?: string): Promise<any>;
    getListPosts(
        token: string,
        category_id?: string,
        last_id?: string,
        index?: string,
        count?: string,
        user_id?: string,
    ): Promise<any>;
    checkNewItem(lastId?: string, category_id?: string): Promise<any>;
    searchPosts(
        token?: string,
        keyword?: string,
        category_id?: string,
        duration_min?: string,
        duration_max?: string,
        user_id?: string,
        index?: string,
        count?: string,
    ): Promise<any>;

    getComment(
        token: string,
        postId: string,
        index: number,
        count: number,
        user_id?: string,
    ): Promise<any>;
}

export interface IPostCommand {
    addPost(
        token: string,
        left_video?: Express.Multer.File,
        right_video?: Express.Multer.File,
        described?: string,
        device_slave?: string,
        course_id?: string,
        exercise_id?: string,
        device_master?: string,
        reference_post_id?: string,
        exercise_tag?: string,
    ): Promise<any>;
    editPost(
        token: string,
        postId: string,
        described?: string,
        video_indices?: string,
        left_video?: Express.Multer.File,
        right_video?: Express.Multer.File,
    ): Promise<any>;
    deletePost(token: string, postId: string): Promise<any>;

    reportPost(token: string, postId: string, subject: string, details: string): Promise<any>;
    likePost(token: string, postId: string): Promise<any>;
    setComment(
        token: string,
        postId: string,
        index: number,
        count: number,
        comment?: string,
        score?: string,
        detail_mistakes?: string,
    ): Promise<any>;
}
