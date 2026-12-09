package com.yhcanbay.melodify.data

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.migration.Migration
import androidx.sqlite.db.SupportSQLiteDatabase

@Database(
    entities = [LibraryEntity::class, TrackEntity::class, DownloadJobEntity::class, PlaybackRecoveryEntity::class],
    version = 2,
    exportSchema = true,
)
abstract class MelodifyDatabase : RoomDatabase() {
    abstract fun melodify(): MelodifyDao

    companion object {
        private val trackMetadataMigration = object : Migration(1, 2) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE tracks ADD COLUMN album TEXT")
                db.execSQL("ALTER TABLE tracks ADD COLUMN albumArtist TEXT")
                db.execSQL("ALTER TABLE tracks ADD COLUMN genre TEXT")
                db.execSQL("ALTER TABLE tracks ADD COLUMN composer TEXT")
                db.execSQL("ALTER TABLE tracks ADD COLUMN year INTEGER")
                db.execSQL("ALTER TABLE tracks ADD COLUMN webpageUrl TEXT")
                db.execSQL("ALTER TABLE tracks ADD COLUMN metadataVersion INTEGER NOT NULL DEFAULT 0")
            }
        }
        @Volatile private var instance: MelodifyDatabase? = null

        fun get(context: Context): MelodifyDatabase = instance ?: synchronized(this) {
            instance ?: Room.databaseBuilder(context.applicationContext, MelodifyDatabase::class.java, "melodify-mobile.db")
                .addMigrations(trackMetadataMigration)
                // Never enable destructive migration or main-thread queries.
                .build().also { instance = it }
        }
    }
}
