import { normalizeText } from '../../../common/utils/text.util';

const PREFIX =
  /^(pix (enviado|recebido)|pagamento com pix|transferencia (enviada|recebida)|pagamento)( |$)/;

/** Nome do estabelecimento ou da pessoa, para reconhecê-los de novo. Vazio quando o banco não diz. */
export const merchantKey = (description: string): string =>
  normalizeText(description).replace(PREFIX, '');
