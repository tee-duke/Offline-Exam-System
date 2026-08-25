import { Module } from '@nestjs/common';
import { QuestionNormalizerService } from './question-normalizer.service';
import { QuestionSourceService } from './question-source.service';
import { AlocProvider } from './providers/aloc/aloc.provider';

@Module({
  providers: [QuestionNormalizerService, QuestionSourceService, AlocProvider],
  exports: [QuestionNormalizerService, QuestionSourceService],
})
export class QuestionProvidersModule {}
