package com.yhcanbay.melodify.data

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.migration.Migration
import androidx.sqlite.db.SupportSQLiteDatabase

@Database(
    entities = [LibraryEntity::class, TrackEntity::class, DownloadJobEntity::class, PlaybackRecoveryEntity::class, ListeningEventEntity::class, PlaylistEntity::class, PlaylistRemovalEntity::class],
    version = 4,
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
        private val listeningMigration = object : Migration(2, 3) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("CREATE TABLE IF NOT EXISTS listening_events (id TEXT NOT NULL PRIMARY KEY, videoUrl TEXT NOT NULL, playedAt INTEGER NOT NULL, accountKey TEXT, synced INTEGER NOT NULL)")
                db.execSQL("CREATE INDEX IF NOT EXISTS index_listening_events_accountKey_synced_playedAt ON listening_events (accountKey, synced, playedAt)")
            }
        }
        private val playlistMigration = object : Migration(3, 4) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("CREATE TABLE IF NOT EXISTS playlists (libraryId TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL, description TEXT NOT NULL, createdAt INTEGER NOT NULL, updatedAt INTEGER NOT NULL, entries TEXT NOT NULL, PRIMARY KEY(libraryId, id), FOREIGN KEY(libraryId) REFERENCES libraries(id) ON UPDATE NO ACTION ON DELETE NO ACTION)")
                db.execSQL("CREATE TABLE IF NOT EXISTS playlist_removals (accountKey TEXT NOT NULL, playlistId TEXT NOT NULL, PRIMARY KEY(accountKey, playlistId))")
            }
        }
        @Volatile private var instance: MelodifyDatabase? = null

        fun get(context: Context): MelodifyDatabase = instance ?: synchronized(this) {
            instance ?: Room.databaseBuilder(context.applicationContext, MelodifyDatabase::class.java, "melodify-mobile.db")
                .addMigrations(trackMetadataMigration, listeningMigration, playlistMigration)
                // Never enable destructive migration or main-thread queries.
                .build().also { instance = it }
        }
    }
}
