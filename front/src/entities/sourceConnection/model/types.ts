export interface ISourceConnectionResponse {
  connection_info: Array<ISourceConnectionInfo>;
}

export interface ISourceConnectionInfo {
  description: string;
  failed_message: string;
  id: string;
  ip_address: string;
  name: string;
  password: string;
  private_key: string;
  public_key: string;
  source_group_id: string;
  ssh_port: number;
  status: string;
  user: string;
  // Set on connections of a CSP source group: which cloud resource the connection is.
  resource_type?: string;
  resource_id?: string;
  zone?: string;
  // Set on connections of a MinIO source group. The keys come back encrypted and are never shown.
  os_access_type?: string;
  os_endpoint?: string;
  os_use_ssl?: boolean;
  os_scan_bucket?: string;
  os_scan_prefix?: string;
}

export interface ISourceInfraInfoResponse {
  connection_id: string;
  infra_data: string;
  saved_time: string;
  status: string;
}

export interface ISourceSoftwareCollectResponse {
  connection_id: string;
  software_data: string;
  saved_time: string;
  status: string;
}

export interface ISourceInfraInfo {
  collectInfraStatus: string;
  collectInfraDateTime: string;
  // Structured collected infra (object from get-infra-info) shown in the viewer.
  infraData: any;
  viewInfra: boolean;
}

export interface ISourceSoftwareCollect {
  collectSwStatus: string;
  collectSwDateTime: string;
  // Structured collected software (object from get-software-info).
  softwareData: any;
  viewSW: boolean;
}

export interface ISourceConnection
  extends ISourceConnectionInfo,
    ISourceInfraInfo,
    ISourceSoftwareCollect {
  type: string;
}

export type SourceConnectionTableTypes =
  | 'name'
  | 'id'
  | 'description'
  | 'type'
  | 'ip'
  | 'port'
  | 'user'
  | 'password'
  | 'privateKey'
  | 'publicKey'
  | SourceInfraCollectTableTypes
  | SourceSoftWareCollectTableTypes;

type SourceInfraCollectTableTypes =
  | 'collectInfraStatus'
  | 'collectInfraDateTime'
  | 'viewInfra';

type SourceSoftWareCollectTableTypes =
  | 'collectSwStatus'
  | 'collectSwDatetime'
  | 'viewSW';
