<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // The initial answers migration already includes this column in fresh
        // installs. Keep this migration safe for both historical schemas.
        if (!Schema::hasColumn('answers', 'attempt_id')) {
            Schema::table('answers', function (Blueprint $table) {
                $table->unsignedBigInteger('attempt_id')->nullable();
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasColumn('answers', 'attempt_id')) {
            Schema::table('answers', function (Blueprint $table) {
                $table->dropColumn('attempt_id');
            });
        }
    }
};
