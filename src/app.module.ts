import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PhoneController } from './app.controller';
import { PhoneService } from './app.service';

@Module({
  imports: [
    TypeOrmModule.forRoot({
      type: 'postgres',
      host: 'localhost',
      port: 5432,
      username: 'palprashant',
      password: 'root1234',
      database: 'location_101',
      autoLoadEntities: true,
      synchronize: false,
    }),
  ],
  controllers: [PhoneController],
  providers: [PhoneService],
})
export class AppModule {}